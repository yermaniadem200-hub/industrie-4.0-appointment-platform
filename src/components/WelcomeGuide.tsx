import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { MascotOwl } from "./MascotOwl";

type GuideLang = "fr" | "ar" | "en";

const LANGS: { id: GuideLang; label: string }[] = [
  { id: "fr", label: "Français" },
  { id: "ar", label: "العربية" },
  { id: "en", label: "English" },
];

const COPY = {
  fr: {
    bubble: "Ouvrir la présentation de la plateforme",
    close: "Fermer",
    language: "Langue",
    title: "Bienvenue",
    intro: "Cette plateforme sert à demander et à gérer des rendez-vous médicaux.",
    patientsLabel: "Patients",
    patients: "Choisissez un créneau libre et envoyez votre demande.",
    staffLabel: "Personnel médical",
    staff: "Acceptez, refusez ou reportez la demande, et laissez un message au patient.",
  },
  ar: {
    bubble: "افتح التعريف بالمنصة",
    close: "إغلاق",
    language: "اللغة",
    title: "مرحباً",
    intro: "تُستخدم هذه المنصة لطلب المواعيد الطبية وإدارتها.",
    patientsLabel: "المرضى",
    patients: "اختَر وقتاً متاحاً وأرسل طلبك.",
    staffLabel: "الطاقم الطبي",
    staff: "يمكنه قبول الطلب أو رفضه أو تأجيله، مع رسالة للمريض.",
  },
  en: {
    bubble: "Open the platform introduction",
    close: "Close",
    language: "Language",
    title: "Welcome",
    intro: "This platform is for booking and managing medical appointments.",
    patientsLabel: "Patients",
    patients: "Choose an open time and send your request.",
    staffLabel: "Medical staff",
    staff: "Accept, decline, or reschedule the request, and leave a message for the patient.",
  },
} as const;

function storedLang(): GuideLang {
  try {
    const value = localStorage.getItem("rdv-guide-lang");
    if (value === "fr" || value === "ar" || value === "en") return value;
  } catch {
    return "fr";
  }
  return "fr";
}

export function WelcomeGuide() {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<GuideLang>("fr");
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const copy = COPY[lang];
  const rtl = lang === "ar";

  useEffect(() => {
    setLang(storedLang());
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  function choose(next: GuideLang) {
    setLang(next);
    try {
      localStorage.setItem("rdv-guide-lang", next);
    } catch {
      return;
    }
  }

  function toggle() {
    setOpen((value) => !value);
  }

  return (
    <div
      ref={rootRef}
      className="fixed bottom-4 right-4 z-40 flex w-[min(22rem,calc(100vw-2rem))] flex-col items-end gap-3"
    >
      {open && (
        <section
          id="welcome-guide"
          role="dialog"
          aria-labelledby={titleId}
          lang={lang}
          className="guide-pop card-surface w-full p-4"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1" role="tablist" aria-label={copy.language}>
              {LANGS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={lang === item.id}
                  lang={item.id}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-xs font-semibold",
                    lang === item.id
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-foreground",
                  )}
                  onClick={() => choose(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="rounded-md p-1 text-muted-foreground hover:bg-secondary"
              onClick={() => setOpen(false)}
              aria-label={copy.close}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div
            key={lang}
            dir={rtl ? "rtl" : "ltr"}
            className="guide-pop space-y-3 text-sm leading-relaxed"
          >
            <h2 id={titleId} className="font-display text-xl">
              {copy.title}
            </h2>
            <p>{copy.intro}</p>
            <div className="space-y-2">
              <p className="rounded-md bg-secondary px-3 py-2">
                <span className="font-semibold">{copy.patientsLabel}</span>
                <span className="mt-0.5 block text-muted-foreground">{copy.patients}</span>
              </p>
              <p className="rounded-md bg-secondary px-3 py-2">
                <span className="font-semibold">{copy.staffLabel}</span>
                <span className="mt-0.5 block text-muted-foreground">{copy.staff}</span>
              </p>
            </div>
          </div>
        </section>
      )}
      <button
        ref={buttonRef}
        type="button"
        className="guide-float flex h-16 w-16 items-center justify-center rounded-full border border-border bg-card shadow-lg"
        aria-expanded={open}
        aria-controls="welcome-guide"
        aria-label={copy.bubble}
        onClick={toggle}
      >
        <MascotOwl mood="happy" className="h-11 w-11" />
      </button>
    </div>
  );
}
