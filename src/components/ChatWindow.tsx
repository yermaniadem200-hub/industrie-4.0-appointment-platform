import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mic, MicOff, RefreshCw, Send, WifiOff } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { notifyBookingSent } from "@/lib/booking-toasts";
import { instantChatReply } from "@/lib/chat-cache";
import { ApiError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import type { Appointment } from "@/types";
import { AppointmentTicket } from "./AppointmentTicket";
import { formatDate, StatusBadge } from "./common";
import { HexBadge } from "./HexBadge";

interface Msg {
  id: number;
  role: "user" | "bot";
  text: string;
  created_at: string;
  appointment?: Appointment;
}

const WELCOME = "Bonjour à vous ! Comment puis-je vous aider aujourd'hui ?";
const QUICK_QUESTIONS = [
  "Comment puis-je demander un rendez-vous ?",
  "Qu'est-ce que ce site / cette clinique ?",
  "Quels sont les horaires d'ouverture ?",
] as const;
let seq = 0;
const welcome = (): Msg => ({
  id: ++seq,
  role: "bot",
  text: WELCOME,
  created_at: new Date().toISOString(),
});
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

interface StoredMessage {
  role: "user" | "bot";
  text: string;
  created_at: string;
  appointment?: Appointment;
}

function storageKeyFor(userId: string, professionalId: string) {
  return userId && professionalId ? `rdv-chat:${userId}:${professionalId}` : "";
}

function readStored(key: string): { conversationId?: string; messages: StoredMessage[] } | null {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { conversationId?: string; messages?: StoredMessage[] };
    if (!parsed || !Array.isArray(parsed.messages)) return null;
    return { conversationId: parsed.conversationId, messages: parsed.messages };
  } catch {
    return null;
  }
}

function toMessages(rows: StoredMessage[]): Msg[] {
  return [welcome(), ...rows.map((row) => ({ ...row, id: ++seq }))];
}

const ARABIC_TEXT = /[\u0600-\u06FF]/;

interface SpeechResultList {
  length: number;
  [index: number]: { isFinal: boolean; 0?: { transcript: string } };
}

interface SpeechRec {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: SpeechResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function speechRecognition(): SpeechRec | null {
  const w = window as Window & {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

function recognitionLanguage(draft: string, messages: Msg[]) {
  const lastUser = [...messages].reverse().find((message) => message.role === "user")?.text ?? "";
  return ARABIC_TEXT.test(draft) || ARABIC_TEXT.test(lastUser) ? "ar-TN" : "fr-FR";
}

function withoutWelcome(messages: Msg[]): StoredMessage[] {
  return messages
    .filter(
      (message, index) => !(index === 0 && message.role === "bot" && message.text === WELCOME),
    )
    .map(({ role, text, created_at, appointment }) => ({ role, text, created_at, appointment }));
}

export function ChatWindow({
  professionalId,
  professionalName,
  professionalSpecialty,
  initialConversationId,
  onConversationChange,
}: {
  professionalId: string;
  professionalName?: string;
  professionalSpecialty?: string;
  initialConversationId?: string;
  onConversationChange?: (id: string | undefined) => void;
}) {
  const { me, loaded } = useAuth();
  const userId = String(me?.id ?? "");
  const storageKey = storageKeyFor(userId, professionalId);
  const [messages, setMessages] = useState<Msg[]>(() => [welcome()]);
  const [conversationId, setConversationId] = useState<string | undefined>(initialConversationId);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyReady, setHistoryReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [failureNotice, setFailureNotice] = useState("Connexion perdue, réessayer");
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRec | null>(null);
  const dictatedBase = useRef("");
  const conversationRef = useRef(conversationId);
  const saveQueue = useRef(Promise.resolve());
  const queryClient = useQueryClient();
  const appointments = useQuery({
    queryKey: ["appointments", userId],
    queryFn: () => api.appointments.list(),
    enabled: Boolean(userId),
    refetchInterval: 10_000,
  });

  useEffect(() => {
    conversationRef.current = conversationId;
  }, [conversationId]);

  useEffect(() => {
    if (!loaded || !storageKey) return;
    let cancelled = false;
    setHistoryReady(false);
    setLoadingHistory(true);
    const stored = readStored(storageKey);
    if (stored && (stored.messages.length > 0 || stored.conversationId)) {
      setConversationId(stored.conversationId);
      onConversationChange?.(stored.conversationId);
      setMessages(stored.messages.length ? toMessages(stored.messages) : [welcome()]);
      setLoadingHistory(false);
      setHistoryReady(true);
      return;
    }
    const conversationToLoad = initialConversationId;
    const load = conversationToLoad
      ? api.chat.history(conversationToLoad).then(({ messages: rows }) => ({
          conversation_id: conversationToLoad,
          messages: rows,
        }))
      : api.chat.latest(professionalId);
    load
      .then((result) => {
        if (cancelled) return;
        if (result.conversation_id && result.messages.length) {
          setConversationId(result.conversation_id);
          onConversationChange?.(result.conversation_id);
          setMessages(toMessages(result.messages));
        }
      })
      .catch(() => {
        if (conversationToLoad) {
          setConversationId(undefined);
          onConversationChange?.(undefined);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingHistory(false);
          setHistoryReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, storageKey, professionalId]);

  useEffect(() => {
    if (!historyReady || !storageKey) return;
    const saved = withoutWelcome(messages);
    if (!conversationId && saved.length === 0) {
      localStorage.removeItem(storageKey);
      return;
    }
    localStorage.setItem(storageKey, JSON.stringify({ conversationId, messages: saved }));
  }, [historyReady, storageKey, conversationId, messages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending, failed]);

  useEffect(() => () => recognitionRef.current?.abort(), []);

  function stopDictation() {
    recognitionRef.current?.stop();
    setListening(false);
  }

  function voiceFailure(error: string) {
    if (error === "aborted" || error === "no-speech") return;
    if (error === "not-allowed" || error === "service-not-allowed") {
      setVoiceError("Accès au micro refusé. Autorisez le microphone pour dicter votre message.");
      return;
    }
    if (error === "language-not-supported") {
      setVoiceError("Cette langue de dictée n'est pas prise en charge par le navigateur.");
      return;
    }
    if (error === "network") {
      setVoiceError(
        "La reconnaissance vocale est indisponible pour le moment. Réessayez, ou saisissez votre message.",
      );
      return;
    }
    setVoiceError("La dictée vocale a été interrompue. Réessayez.");
  }

  function toggleDictation() {
    if (listening) {
      stopDictation();
      return;
    }
    setVoiceError("");
    const recognition = speechRecognition();
    if (!recognition) {
      setVoiceError(
        "La dictée vocale n'est pas disponible dans ce navigateur. Utilisez Chrome ou Edge.",
      );
      return;
    }
    dictatedBase.current = input.trim() ? `${input.trim()} ` : "";
    recognition.lang = recognitionLanguage(input, messages);
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let spoken = "";
      for (let index = 0; index < event.results.length; index += 1) {
        spoken += event.results[index][0]?.transcript ?? "";
      }
      setInput(`${dictatedBase.current}${spoken}`.replace(/[ \t]+/g, " "));
    };
    recognition.onerror = (event) => voiceFailure(event.error);
    recognition.onend = () => setListening(false);
    try {
      recognitionRef.current?.abort();
      recognition.start();
      recognitionRef.current = recognition;
      setListening(true);
    } catch {
      setVoiceError("Impossible de démarrer le micro.");
      setListening(false);
    }
  }

  function rememberConversation(id: string | undefined) {
    if (!id || id === conversationRef.current) return;
    conversationRef.current = id;
    setConversationId(id);
    onConversationChange?.(id);
  }

  function enqueueSave(message: string) {
    const run = saveQueue.current.then(() =>
      api.chat.send({
        conversation_id: conversationRef.current,
        professional_id: professionalId,
        message,
      }),
    );
    saveQueue.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function send(text: string, retry = false) {
    const message = text.trim();
    if (!message || sending) return;
    stopDictation();
    setFailed(null);
    const instant = instantChatReply(message, professionalName, professionalSpecialty);
    const now = new Date().toISOString();
    if (!retry) {
      setMessages((m) => [
        ...m,
        { id: ++seq, role: "user", text: message, created_at: now },
        ...(instant ? [{ id: ++seq, role: "bot" as const, text: instant, created_at: now }] : []),
      ]);
      setInput("");
    } else if (instant) {
      setMessages((m) => [...m, { id: ++seq, role: "bot", text: instant, created_at: now }]);
    }
    if (instant) {
      void enqueueSave(message)
        .then((res) => rememberConversation(res.conversation_id))
        .catch(() => undefined);
      inputRef.current?.focus();
      return;
    }
    setSending(true);
    try {
      const res = await enqueueSave(message);
      rememberConversation(res.conversation_id);
      setMessages((m) => [
        ...m,
        {
          id: ++seq,
          role: "bot",
          text: res.reply,
          created_at: new Date().toISOString(),
          appointment: res.appointment,
        },
      ]);
      if (res.appointment) {
        notifyBookingSent();
        void queryClient.invalidateQueries({ queryKey: ["appointments"] });
      }
    } catch (error) {
      setFailed(message);
      setFailureNotice(
        error instanceof ApiError && error.message ? error.message : "Connexion perdue, réessayer",
      );
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send(input);
    }
  }

  function shownAppointment(appointment?: Appointment) {
    if (!appointment) return undefined;
    const live = appointments.data?.find((item) => String(item.id) === String(appointment.id));
    return live ? { ...appointment, ...live } : appointment;
  }

  function appointmentFromText(text: string) {
    const match = text.match(/(\d{2})\/(\d{2})\/(\d{4}) à (\d{2}:\d{2})/);
    if (!match || !appointments.data) return undefined;
    const date = `${match[3]}-${match[2]}-${match[1]}`;
    const matches = appointments.data.filter(
      (item) => item.date === date && item.start_time === match[4],
    );
    return matches.find((item) => item.status !== "cancelled") ?? matches.at(-1);
  }

  function reset() {
    stopDictation();
    if (storageKey) localStorage.removeItem(storageKey);
    setConversationId(undefined);
    onConversationChange?.(undefined);
    setMessages([welcome()]);
    setFailed(null);
    setInput("");
  }

  return (
    <section
      className="card-surface flex h-[min(40rem,calc(100dvh-8rem))] min-h-[28rem] flex-col overflow-hidden"
      aria-label="Conversation avec l'assistant"
    >
      <header className="flex items-center justify-between gap-2 border-b bg-secondary px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <HexBadge size="sm">AI</HexBadge>
          <div className="min-w-0">
            <p className="truncate font-display font-bold">Assistant IA</p>
          </div>
        </div>
        <button
          className="btn btn-outline shrink-0 px-3 py-1.5 text-xs"
          onClick={reset}
          disabled={sending}
        >
          <RefreshCw className="h-3.5 w-3.5" /> Nouvelle conversation
        </button>
      </header>

      <div
        className="flex-1 space-y-4 overflow-y-auto px-3 py-4 sm:px-5"
        aria-live="polite"
        aria-relevant="additions"
      >
        {loadingHistory && (
          <p className="text-center text-sm text-muted-foreground" role="status">
            Chargement de l'historique…
          </p>
        )}
        {messages.map((m) => {
          const appointment =
            shownAppointment(m.appointment) ??
            (m.role === "bot" ? appointmentFromText(m.text) : undefined);
          return (
            <div
              key={m.id}
              className={cn("flex flex-col", m.role === "user" ? "items-end" : "items-start")}
            >
              <div
                dir="auto"
                className={cn(
                  "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-[0.95rem] leading-relaxed sm:max-w-[75%]",
                  m.role === "user"
                    ? "rounded-br-sm bg-primary text-primary-foreground"
                    : "rounded-bl-sm bg-secondary text-foreground",
                )}
              >
                <span className="sr-only">{m.role === "user" ? "Vous : " : "Assistant : "}</span>
                {m.text}
              </div>
              <time className="mt-1 px-1 text-xs text-muted-foreground" dateTime={m.created_at}>
                {time(m.created_at)}
              </time>

              {appointment && appointment.status === "confirmed" && (
                <AppointmentTicket
                  className="mt-2 w-full max-w-xs"
                  appointment={appointment}
                  fallbackName={professionalName}
                />
              )}
              {appointment && appointment.status !== "confirmed" && (
                <div className="card-surface mt-2 w-full max-w-xs border-l-4 border-l-primary p-3 text-sm">
                  <p className="font-display font-bold">
                    {appointment.professional_name ?? professionalName}
                  </p>
                  <p className="capitalize">{formatDate(appointment.date)}</p>
                  <p>
                    {appointment.start_time} – {appointment.end_time}
                  </p>
                  {appointment.specialist_message && (
                    <p className="mt-1 whitespace-pre-wrap text-foreground">
                      Message du médecin : {appointment.specialist_message}
                    </p>
                  )}
                  <div className="mt-2">
                    <StatusBadge status={appointment.status} date={appointment.date} />
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {sending && (
          <div className="flex items-center gap-2" role="status">
            <div
              className="flex gap-1 rounded-2xl rounded-bl-sm bg-secondary px-4 py-3"
              aria-hidden="true"
            >
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="typing-dot h-2 w-2 rounded-full bg-muted-foreground"
                  style={{ animationDelay: `${i * 0.15}s` }}
                />
              ))}
            </div>
            <span className="text-xs text-muted-foreground">le bot écrit…</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {failed && (
        <div
          className="flex items-center justify-between gap-2 border-t bg-accent px-4 py-2 text-sm text-accent-foreground"
          role="alert"
        >
          <span className="flex items-center gap-2">
            <WifiOff className="h-4 w-4" /> {failureNotice}
          </span>
          <button className="btn btn-primary px-3 py-1 text-xs" onClick={() => send(failed, true)}>
            Réessayer
          </button>
        </div>
      )}

      {voiceError && (
        <p className="border-t px-4 py-2 text-sm text-primary" role="alert">
          {voiceError}
        </p>
      )}
      <div
        className="flex flex-wrap gap-2 border-t px-3 pt-3"
        role="group"
        aria-label="Questions fréquentes"
      >
        {QUICK_QUESTIONS.map((question) => (
          <button
            key={question}
            type="button"
            className="btn btn-outline h-auto px-3 py-1.5 text-left text-xs leading-snug"
            disabled={sending}
            onClick={() => send(question)}
          >
            {question}
          </button>
        ))}
      </div>
      <form
        className="flex items-end gap-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <label htmlFor="chat-input" className="sr-only">
          Votre message
        </label>
        <textarea
          id="chat-input"
          ref={inputRef}
          dir="auto"
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
          placeholder={listening ? "Parlez, le texte apparaît ici…" : "Écrivez votre message…"}
          className="field max-h-32 min-h-[44px] flex-1 resize-none"
        />
        <button
          type="button"
          className={cn("btn h-11 px-3", listening ? "btn-primary animate-pulse" : "btn-outline")}
          onClick={toggleDictation}
          disabled={sending}
          aria-pressed={listening}
          aria-label={listening ? "Arrêter la dictée" : "Dicter le message"}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <button
          type="submit"
          className="btn btn-primary h-11"
          disabled={sending || !input.trim()}
          aria-label="Envoyer"
        >
          <Send className="h-4 w-4" /> <span className="hidden sm:inline">Envoyer</span>
        </button>
      </form>
      {listening && (
        <p className="px-4 pb-3 text-xs text-muted-foreground" role="status">
          Écoute en cours…
        </p>
      )}
    </section>
  );
}
