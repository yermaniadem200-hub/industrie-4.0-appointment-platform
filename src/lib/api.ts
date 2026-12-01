import { toast } from "sonner";
import type {
  Appointment,
  AvailabilityResponse,
  DoctorUnavailability,
  AvailabilitySettings,
  BlockedSlot,
  BlockedSlotInput,
  BookingRules,
  ChatHistoryMessage,
  ChatRequest,
  ChatResponse,
  ClientDashboard,
  ClientRow,
  Holiday,
  Me,
  NewAppointmentInput,
  Notification,
  ProDashboard,
  Professional,
  Profile,
  Role,
  Service,
  TimeOff,
} from "@/types";
import { MockHttpError, mockIcs, mockRequest } from "./mock";
import { dashboardData } from "./dashboard-data";
import { getOptionalSupabase, supabaseEnvReady } from "./supabase";
import {
  currentUser,
  login,
  register,
  resetPassword,
  signOut,
  updateCurrentPassword,
  updateProfile,
} from "./local-auth";
import {
  supabaseCurrentUser,
  supabaseLogin,
  supabaseRegister,
  supabaseSignOut,
  supabaseUpdatePassword,
  supabaseUpdateProfile,
} from "./supabase-auth";

function apiOrigin(): string {
  if (typeof window !== "undefined") return "";
  const configured = String(import.meta.env.VITE_API_URL ?? "")
    .replace(/\/$/, "")
    .replace(/\/api$/, "");
  return configured || "http://127.0.0.1:8000";
}

function tunnelHeaders(): HeadersInit | undefined {
  if (typeof window === "undefined") return undefined;
  if (!window.location.hostname.includes("ngrok")) return undefined;
  return { "ngrok-skip-browser-warning": "1" };
}
export const USE_MOCK = String(import.meta.env.VITE_USE_MOCK ?? "false") === "true";

export class ApiError extends Error {
  status: number;
  fields: Record<string, string>;
  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

let onUnauthorized: () => void = () => {
  if (typeof window !== "undefined") window.location.assign("/connexion");
};
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

interface Opts {
  silent401?: boolean;
  quiet?: boolean;
  timeoutMs?: number;
}

interface ApiErrorPayload {
  message?: string;
  error?: string;
  errors?: Record<string, string>;
  fields?: Record<string, string>;
}

function isHtmlBody(value: unknown): boolean {
  if (typeof value === "string") return /<!doctype html>|<html[\s>]/i.test(value);
  if (value && typeof value === "object" && "message" in value) {
    return isHtmlBody((value as { message?: unknown }).message);
  }
  return false;
}

function handleError(status: number, data: unknown, opts: Opts): never {
  const payload = data && typeof data === "object" ? (data as ApiErrorPayload) : undefined;
  const rawMessage = payload?.message || payload?.error;
  const message =
    isHtmlBody(data) || isHtmlBody(rawMessage)
      ? status === 404
        ? "Service indisponible. Vérifiez que l'API FastAPI est démarrée."
        : "Le serveur a renvoyé une réponse inattendue."
      : rawMessage || "Une erreur est survenue.";
  if (status === 401) {
    if (!opts.silent401) onUnauthorized();
    throw new ApiError(401, "Session expirée, veuillez vous reconnecter.");
  }
  if (status === 409) {
    const taken = message || "Ce créneau n'est pas disponible";
    if (!opts.quiet) toast.error(taken);
    throw new ApiError(409, taken);
  }
  if (status === 422) {
    const fields: Record<string, string> = payload?.errors ?? payload?.fields ?? {};
    throw new ApiError(422, message || "Certains champs sont invalides.", fields);
  }
  if (!opts.quiet) toast.error(message);
  throw new ApiError(status, message);
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  opts: Opts = {},
): Promise<T> {
  const fullPath = `/api${path}`;
  if (USE_MOCK) {
    try {
      return (await mockRequest(method, fullPath, body)) as T;
    } catch (e) {
      if (e instanceof MockHttpError) handleError(e.status, e.data, opts);
      throw e;
    }
  }
  let res: Response;
  try {
    const headers = new Headers();
    if (body !== undefined) headers.set("Content-Type", "application/json");
    headers.set("Accept", "application/json");
    const supabase = getOptionalSupabase();
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      if (data.session?.access_token) {
        headers.set("Authorization", `Bearer ${data.session.access_token}`);
      }
    }
    const origin = apiOrigin();
    const target = origin ? `${origin}${fullPath}` : fullPath;
    const extra = tunnelHeaders();
    if (extra) {
      for (const [key, value] of Object.entries(extra)) headers.set(key, value);
    }
    res = await fetch(target, {
      method,
      credentials: origin ? "include" : "same-origin",
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined,
    });
  } catch (error) {
    const timedOut =
      error instanceof DOMException &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    const message = timedOut
      ? "L'assistant met trop de temps à répondre. Réessayez dans un instant."
      : "Impossible de joindre le serveur.";
    if (!opts.quiet) toast.error(message);
    throw new ApiError(0, timedOut ? message : "Connexion perdue");
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: isHtmlBody(text) ? "Réponse HTML inattendue du serveur." : text };
  }
  if (!res.ok) handleError(res.status, data, opts);
  return data as T;
}

const qs = (o: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => v && p.set(k, v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

async function uploadPhoto(file: File): Promise<{ photo_url: string }> {
  if (USE_MOCK) return { photo_url: URL.createObjectURL(file) };
  const fd = new FormData();
  fd.append("photo", file);
  let res: Response;
  try {
    const origin = apiOrigin();
    res = await fetch(`${origin}/api/profile/photo`, {
      method: "POST",
      credentials: origin ? "include" : "same-origin",
      headers: tunnelHeaders(),
      body: fd,
    });
  } catch {
    toast.error("Impossible de joindre le serveur.");
    throw new ApiError(0, "Connexion perdue");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) handleError(res.status, data, {});
  return data;
}

export const api = {
  auth: {
    register: (b: { role: Role; email: string; password: string }) =>
      supabaseEnvReady
        ? supabaseRegister(b.email, b.password, b.role)
        : register(b.email, b.password, b.role),
    login: (b: { role: Role; email: string; password: string }) =>
      supabaseEnvReady
        ? supabaseLogin(b.email, b.password, b.role)
        : login(b.email, b.password, b.role),
    logout: () => (supabaseEnvReady ? supabaseSignOut() : signOut()),
    me: async () => (supabaseEnvReady ? supabaseCurrentUser() : currentUser()),
    updatePassword: (password: string) =>
      supabaseEnvReady ? supabaseUpdatePassword(password) : updateCurrentPassword(password),
    resetPassword: (b: { role: Role; email: string; password: string }) =>
      resetPassword(b.email, b.password, b.role),
  },
  profile: {
    get: async () => {
      const me = supabaseEnvReady ? await supabaseCurrentUser() : currentUser();
      if (!me) throw new ApiError(401, "Aucun compte n'est connecté.");
      return {
        name: me.name ?? "",
        full_name: me.name ?? "",
        phone: me.phone ?? "",
        specialty: me.specialty ?? "",
        address: me.clinic_address ?? "",
      } satisfies Profile & { full_name: string };
    },
    update: async (b: Profile) => {
      const patch = {
        name: b.name.trim(),
        phone: b.phone.replace(/\D/g, ""),
        profile_completed: true,
        specialty: b.specialty?.trim() ?? "",
        clinic_address: b.address?.trim() ?? "",
      };
      if (supabaseEnvReady) return supabaseUpdateProfile(patch);
      const me = currentUser();
      if (!me) throw new ApiError(401, "Aucun compte local n'est connecté.");
      return updateProfile(patch);
    },
    uploadPhoto,
    deletePhoto: () => request<void>("DELETE", "/profile/photo"),
  },
  dashboard: {
    client: () => request<ClientDashboard>("GET", "/dashboard/client"),
    pro: () => request<ProDashboard>("GET", "/dashboard/pro"),
  },
  professionals: {
    list: async (f: { q?: string; specialty?: string; city?: string } = {}) => {
      const rows = await request<Professional[]>("GET", `/professionals${qs(f)}`);
      return rows.map((item) => ({
        ...item,
        user_id: item.user_id ?? item.id,
        full_name: item.full_name ?? item.name,
        name: item.name ?? item.full_name ?? "",
        clinic_address: item.clinic_address ?? item.address ?? "",
        fee_dt: item.fee_dt ?? 0,
      }));
    },
    get: (id: string) => request<Professional>("GET", `/professionals/${id}`),
    availability: (id: string, start: string, end: string) =>
      request<AvailabilityResponse>(
        "GET",
        `/professionals/${id}/availability${qs({ start, end })}`,
      ),
    unavailability: (id: string, start: string, end: string) =>
      request<DoctorUnavailability>(
        "GET",
        `/professionals/${id}/unavailability${qs({ start, end })}`,
      ),
  },
  chat: {
    send: (b: ChatRequest) =>
      request<ChatResponse>("POST", "/chat", b, { quiet: true, timeoutMs: 45_000 }),
    latest: (professionalId: string) =>
      request<{ conversation_id: string | null; messages: ChatHistoryMessage[] }>(
        "GET",
        `/chat${qs({ professional_id: professionalId })}`,
        undefined,
        { quiet: true, silent401: true },
      ),
    history: (id: string) =>
      request<{ messages: ChatHistoryMessage[] }>(
        "GET",
        `/chat/${encodeURIComponent(id)}`,
        undefined,
        { quiet: true, silent401: true },
      ),
  },
  appointments: {
    list: (start?: string, end?: string) =>
      request<Appointment[]>("GET", `/appointments${qs({ start, end })}`),
    create: (b: NewAppointmentInput) => request<Appointment>("POST", "/appointments", b),
    confirm: (id: string) => request<Appointment>("POST", `/appointments/${id}/confirm`),
    reject: (id: string) => request<Appointment>("POST", `/appointments/${id}/reject`),
    proposeReschedule: (
      id: string,
      b: { proposed_date: string; proposed_start_time: string; message?: string },
    ) => request<Appointment>("POST", `/appointments/${id}/propose-reschedule`, b),
    acceptReschedule: (id: string) =>
      request<Appointment>("POST", `/appointments/${id}/accept-reschedule`),
    declineReschedule: (id: string) =>
      request<Appointment>("POST", `/appointments/${id}/decline-reschedule`),
    cancel: (id: string, message?: string) =>
      request<Appointment>("POST", `/appointments/${id}/cancel`, {
        message: message?.trim() || null,
      }),
    archive: (id: string) => request<Appointment>("POST", `/appointments/${id}/archive`),
  },
  services: {
    list: () => request<Service[]>("GET", "/services"),
    create: (b: Omit<Service, "id">) => request<Service>("POST", "/services", b),
    update: (id: string | number, b: Partial<Service>) =>
      request<Service>("PUT", `/services/${id}`, b),
    remove: (id: string | number) => request<void>("DELETE", `/services/${id}`),
  },
  availability: {
    get: () => request<AvailabilitySettings>("GET", "/availability"),
    update: (b: AvailabilitySettings) => request<AvailabilitySettings>("PUT", "/availability", b),
  },
  timeOff: {
    list: () => request<TimeOff[]>("GET", "/time-off"),
    create: (b: Omit<TimeOff, "id">) => request<TimeOff>("POST", "/time-off", b),
    remove: (id: number) => request<void>("DELETE", `/time-off/${id}`),
  },
  blockedSlots: {
    list: () => request<BlockedSlot[]>("GET", "/blocked-slots"),
    create: (b: BlockedSlotInput) => request<BlockedSlot>("POST", "/blocked-slots", b),
    remove: (id: number) => request<void>("DELETE", `/blocked-slots/${id}`),
  },
  holidays: {
    list: (year: number) => request<Holiday[]>("GET", `/holidays?year=${year}`),
    toggle: (id: number, enabled: boolean) =>
      request<Holiday>("PUT", `/holidays/${id}`, { enabled }),
    create: (b: { label: string; date: string }) => request<Holiday>("POST", "/holidays", b),
    remove: (id: number) => request<void>("DELETE", `/holidays/${id}`),
  },
  bookingRules: {
    get: () => request<BookingRules>("GET", "/booking-rules"),
    update: (b: BookingRules) => request<BookingRules>("PUT", "/booking-rules", b),
  },
  clients: {
    list: () => request<ClientRow[]>("GET", "/clients"),
    appointments: (id: number) => request<Appointment[]>("GET", `/clients/${id}/appointments`),
    saveNote: (id: number, note: string) => request<void>("PUT", `/clients/${id}/note`, { note }),
    remove: (id: number) => request<void>("DELETE", `/clients/${id}`),
  },
  notifications: {
    list: () => request<Notification[]>("GET", "/notifications", undefined, { quiet: true }),
    markRead: (id: number) =>
      request<void>("POST", `/notifications/${id}/read`, undefined, { quiet: true }),
    markAllRead: () => request<void>("POST", "/notifications/read", undefined, { quiet: true }),
    clear: () => request<void>("DELETE", "/notifications", undefined, { quiet: true }),
  },
};

export function icsHref(a: Appointment): string {
  return USE_MOCK ? mockIcs(a) : `/api/appointments/${a.id}/ics`;
}

export const homeFor = (role: Role): "/client" | "/pro" => (role === "client" ? "/client" : "/pro");
