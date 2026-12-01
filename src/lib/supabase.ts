import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const env = import.meta.env as Record<string, string | undefined>;
const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? env.VITE_SUPABASE_URL ?? "").replace(
  /\/rest\/v1\/?$/,
  "",
);
const key =
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  env.VITE_SUPABASE_ANON_KEY ??
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  env.VITE_SUPABASE_PUBLISHABLE_KEY;

let client: SupabaseClient | undefined;

export const supabaseEnvReady = Boolean(url && key);

export function getOptionalSupabase(): SupabaseClient | null {
  if (!supabaseEnvReady) return null;
  if (!client) {
    client = createClient(url as string, key as string, {
      auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
    });
  }
  return client;
}

export function getSupabase() {
  const supabase = getOptionalSupabase();
  if (!supabase) {
    throw new Error(
      "Supabase is not configured. Check the connected Supabase environment variables.",
    );
  }
  return supabase;
}

export function displayError(error: unknown, fallback = "Une erreur est survenue.") {
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    const message = error.message;
    if (/<!doctype html>|<html/i.test(message)) return fallback;
    if (message.includes("appointments_active_slot_unique"))
      return "Ce créneau vient d'être réservé. Choisissez-en un autre.";
    if (message.includes("Failed to fetch") || message.includes("NetworkError"))
      return "Impossible de joindre le serveur.";
    return message;
  }
  return fallback;
}

export function isAvailableFile(file: File) {
  return (
    ["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type) &&
    file.size <= 10 * 1024 * 1024
  );
}

export function safeFileName(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .slice(-100);
}

export const authRedirectUrl = () => {
  const redirect = env.NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL;
  return redirect || `${window.location.origin}/auth/callback`;
};

export type { SupabaseClient };
export default getSupabase;
