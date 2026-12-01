import type { User } from "@supabase/supabase-js";
import type { Me, Role } from "@/types";
import { getOptionalSupabase } from "./supabase";

function mapRole(value: unknown): Role {
  const role = String(value ?? "").toLowerCase();
  if (role === "professional" || role === "doctor" || role === "pro") return "professional";
  return "client";
}

export function mapSupabaseUser(user: User): Me {
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const name =
    typeof metadata.full_name === "string"
      ? metadata.full_name
      : typeof metadata.name === "string"
        ? metadata.name
        : null;
  const phone = typeof metadata.phone === "string" ? metadata.phone : "";
  const role = mapRole(metadata.role);
  const specialty = typeof metadata.specialty === "string" ? metadata.specialty : "";
  const clinicAddress = typeof metadata.clinic_address === "string" ? metadata.clinic_address : "";
  const hasContact = Boolean(name?.trim()) && /^\d{8}$/.test(phone.replace(/\D/g, ""));
  const profileCompleted =
    metadata.profile_completed === true ||
    (role === "professional"
      ? hasContact && Boolean(specialty.trim()) && Boolean(clinicAddress.trim())
      : hasContact);

  return {
    id: user.id,
    email: (user.email ?? "").trim().toLowerCase(),
    role,
    name,
    phone,
    profile_completed: profileCompleted,
    sms_notifications: metadata.sms_notifications !== false,
    email_notifications: metadata.email_notifications !== false,
    ...(role === "professional"
      ? {
          specialty,
          clinic_address: clinicAddress,
          verification_status: "verified" as const,
        }
      : {}),
  };
}

export async function supabaseLogin(email: string, password: string, role: Role): Promise<Me> {
  const client = getOptionalSupabase();
  if (!client) throw new Error("Supabase n'est pas configuré.");
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error || !data.user) throw new Error("Email ou mot de passe incorrect.");
  const me = mapSupabaseUser(data.user);
  if (me.role !== role) {
    await client.auth.signOut();
    throw new Error(
      role === "professional"
        ? "Ce compte n'est pas un espace professionnel."
        : "Ce compte n'est pas un espace client.",
    );
  }
  return me;
}

export async function supabaseRegister(email: string, password: string, role: Role): Promise<Me> {
  const client = getOptionalSupabase();
  if (!client) throw new Error("Supabase n'est pas configuré.");
  const { data, error } = await client.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: {
        role,
        profile_completed: false,
      },
    },
  });
  if (error || !data.user) throw new Error(error?.message || "Impossible de créer le compte.");
  return mapSupabaseUser(data.user);
}

export async function supabaseCurrentUser(): Promise<Me | null> {
  const client = getOptionalSupabase();
  if (!client) return null;
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return null;
  return mapSupabaseUser(data.user);
}

export async function supabaseSignOut() {
  const client = getOptionalSupabase();
  if (!client) return;
  await client.auth.signOut();
}

export async function supabaseUpdateProfile(values: Partial<Me>): Promise<Me> {
  const client = getOptionalSupabase();
  if (!client) throw new Error("Supabase n'est pas configuré.");
  const { data: current, error: currentError } = await client.auth.getUser();
  if (currentError || !current.user) throw new Error("Session expirée, veuillez vous reconnecter.");
  const next = { ...mapSupabaseUser(current.user), ...values };
  const { data, error } = await client.auth.updateUser({
    data: {
      full_name: next.name,
      role: next.role,
      phone: next.phone,
      specialty: next.specialty ?? "",
      clinic_address: next.clinic_address ?? "",
      profile_completed: true,
    },
  });
  if (error || !data.user) throw new Error(error?.message || "Impossible d'enregistrer le profil.");
  return mapSupabaseUser(data.user);
}

export async function supabaseUpdatePassword(password: string) {
  const client = getOptionalSupabase();
  if (!client) throw new Error("Supabase n'est pas configuré.");
  const { error } = await client.auth.updateUser({ password });
  if (error) throw new Error(error.message || "Impossible de modifier le mot de passe.");
}
