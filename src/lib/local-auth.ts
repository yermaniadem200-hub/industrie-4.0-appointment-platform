import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type { Me, Role } from "@/types";
import { clearProfessionalDashboardMemory } from "@/lib/professional-dashboard-store";
import { resetMockSessionData } from "./mock";

const ACCOUNTS_KEY = "rdv.local-testing.accounts.v1";
const SESSION_KEY = "rdv.local-testing.session.v1";
const PASSWORD_ITERATIONS = 120_000;
const memoryStorage = new Map<string, string>();
let randomCounter = 0;

type StoredAccount = {
  profile: Me;
  passwordSalt: string;
  passwordHash: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readValue(key: string): string | null {
  return memoryStorage.get(key) ?? null;
}

function writeValue(key: string, value: string) {
  memoryStorage.set(key, value);
}

function removeValue(key: string) {
  memoryStorage.delete(key);
}

function normalizeStoredAccount(value: unknown): StoredAccount | null {
  if (!isRecord(value) || !isRecord(value.profile)) return null;
  const storedProfile = value.profile;
  const id = storedProfile.id;
  const role = storedProfile.role;
  const email = storedProfile.email;
  if (
    (typeof id !== "string" && typeof id !== "number") ||
    String(id).trim() === "" ||
    (role !== "client" && role !== "professional") ||
    typeof email !== "string" ||
    typeof value.passwordSalt !== "string" ||
    !/^(?:[\da-f]{2}){16,}$/i.test(value.passwordSalt) ||
    typeof value.passwordHash !== "string" ||
    !/^(?:[\da-f]{2}){32}$/i.test(value.passwordHash)
  ) {
    return null;
  }

  const profile: Me = {
    id,
    role,
    email: email.trim().toLowerCase(),
    name: typeof storedProfile.name === "string" ? storedProfile.name : null,
    phone: typeof storedProfile.phone === "string" ? storedProfile.phone : "",
    profile_completed: false,
    sms_notifications: storedProfile.sms_notifications !== false,
    email_notifications: storedProfile.email_notifications !== false,
    ...(role === "professional"
      ? {
          specialty: typeof storedProfile.specialty === "string" ? storedProfile.specialty : "",
          clinic_address:
            typeof storedProfile.clinic_address === "string" ? storedProfile.clinic_address : "",
          clinic_phone:
            typeof storedProfile.clinic_phone === "string" ? storedProfile.clinic_phone : "",
          fee_dt:
            typeof storedProfile.fee_dt === "number" && Number.isFinite(storedProfile.fee_dt)
              ? storedProfile.fee_dt
              : 0,
          license_id: typeof storedProfile.license_id === "string" ? storedProfile.license_id : "",
          verification_status:
            storedProfile.verification_status === "pending" ||
            storedProfile.verification_status === "verified" ||
            storedProfile.verification_status === "rejected"
              ? storedProfile.verification_status
              : "unverified",
        }
      : {}),
  };
  profile.profile_completed = storedProfile.profile_completed === true && profileCompleted(profile);

  return { profile, passwordSalt: value.passwordSalt, passwordHash: value.passwordHash };
}

function readAccounts(): StoredAccount[] {
  if (typeof window === "undefined") return [];
  try {
    const value = readValue(ACCOUNTS_KEY);
    const accounts: unknown = value ? JSON.parse(value) : [];
    return Array.isArray(accounts)
      ? accounts
          .map(normalizeStoredAccount)
          .filter((account): account is StoredAccount => account !== null)
      : [];
  } catch {
    return [];
  }
}

function writeAccounts(accounts: StoredAccount[]) {
  writeValue(ACCOUNTS_KEY, JSON.stringify(accounts));
}

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(value: string) {
  return new Uint8Array(value.match(/.{2}/g)?.map((byte) => Number.parseInt(byte, 16)) ?? []);
}

function getCrypto(): Crypto | null {
  try {
    return globalThis.crypto ?? null;
  } catch {
    return null;
  }
}

function randomBytes(length: number) {
  const bytes = new Uint8Array(length);
  try {
    const cryptoApi = getCrypto();
    if (cryptoApi?.getRandomValues) return cryptoApi.getRandomValues(bytes);
    // eslint-disable-next-line no-empty
  } catch {}
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

async function hashPassword(password: string, salt: Uint8Array) {
  const cryptoApi = getCrypto();
  if (cryptoApi?.subtle) {
    try {
      const key = await cryptoApi.subtle.importKey(
        "raw",
        new TextEncoder().encode(password),
        "PBKDF2",
        false,
        ["deriveBits"],
      );
      const saltBuffer = new ArrayBuffer(salt.byteLength);
      new Uint8Array(saltBuffer).set(salt);
      const derived = await cryptoApi.subtle.deriveBits(
        { name: "PBKDF2", salt: saltBuffer, iterations: PASSWORD_ITERATIONS, hash: "SHA-256" },
        key,
        256,
      );
      return bytesToHex(new Uint8Array(derived));
      // eslint-disable-next-line no-empty
    } catch {}
  }
  const derived = await pbkdf2Async(sha256, password, salt, {
    c: PASSWORD_ITERATIONS,
    dkLen: 32,
    asyncTick: 8,
  });
  return bytesToHex(derived);
}

function makeId() {
  const cryptoApi = getCrypto();
  try {
    if (typeof cryptoApi?.randomUUID === "function") return cryptoApi.randomUUID();
    // eslint-disable-next-line no-empty
  } catch {}
  randomCounter += 1;
  return bytesToHex(randomBytes(16)) + randomCounter.toString(16);
}

function profileCompleted(profile: Me) {
  const name = typeof profile?.name === "string" ? profile.name.trim() : "";
  const phone = typeof profile?.phone === "string" ? profile.phone : "";
  const hasContact = Boolean(name) && /^\d{8}$/.test(phone.replace(/\D/g, ""));
  if (profile?.role === "professional") {
    const specialty = typeof profile.specialty === "string" ? profile.specialty.trim() : "";
    const address = typeof profile.clinic_address === "string" ? profile.clinic_address.trim() : "";
    return hasContact && Boolean(specialty) && Boolean(address);
  }
  return hasContact;
}

function findAccountById(accounts: StoredAccount[], id: Me["id"]) {
  return accounts.find((account) => String(account.profile.id) === String(id));
}

export async function register(email: string, password: string, role: Role): Promise<Me> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || password.length < 8) {
    throw new Error("Saisissez une adresse email et un mot de passe d'au moins 8 caractères.");
  }
  const accounts = readAccounts();
  if (accounts.some((account) => account.profile.email.toLowerCase() === normalizedEmail)) {
    throw new Error("Un compte existe déjà avec cette adresse email sur cet appareil.");
  }

  if (role !== "client" && role !== "professional") {
    throw new Error("Sélectionnez un type de compte valide.");
  }
  const salt = randomBytes(16);
  const profile: Me = {
    id: makeId(),
    role,
    email: normalizedEmail,
    profile_completed: false,
    name: null,
    phone: "",
    sms_notifications: true,
    email_notifications: true,
    ...(role === "professional" ? { verification_status: "unverified" as const } : {}),
  };
  accounts.push({
    profile,
    passwordSalt: bytesToHex(salt),
    passwordHash: await hashPassword(password, salt),
  });
  writeAccounts(accounts);
  return profile;
}

export async function login(email: string, password: string, role: Role): Promise<Me> {
  const normalizedEmail = email.trim().toLowerCase();
  const account = readAccounts().find(
    (candidate) => candidate.profile.email.toLowerCase() === normalizedEmail,
  );
  if (!account || account.profile.role !== role) {
    throw new Error("Email ou mot de passe incorrect.");
  }
  const actualHash = await hashPassword(password, hexToBytes(account.passwordSalt));
  if (actualHash !== account.passwordHash) {
    throw new Error("Email ou mot de passe incorrect.");
  }
  return account.profile;
}

export function currentUser(): Me | null {
  if (typeof window === "undefined") return null;
  const id = readValue(SESSION_KEY)?.trim();
  if (!id) return null;
  const account = findAccountById(readAccounts(), id);
  if (!account) {
    removeValue(SESSION_KEY);
    return null;
  }
  return account.profile;
}

export function setCurrentUser(profile: Me) {
  if (
    !profile ||
    (typeof profile.id !== "string" && typeof profile.id !== "number") ||
    typeof profile.email !== "string" ||
    (profile.role !== "client" && profile.role !== "professional")
  ) {
    throw new Error("Le profil local est incomplet. Veuillez vous reconnecter.");
  }
  const accounts = readAccounts();
  const accountIndex = accounts.findIndex(
    (account) => String(account.profile.id) === String(profile.id),
  );
  if (accountIndex < 0) {
    throw new Error("Compte local introuvable. Veuillez vous reconnecter.");
  }
  const normalizedEmail = profile.email.trim().toLowerCase();
  if (!normalizedEmail)
    throw new Error("Le profil local est incomplet. Veuillez vous reconnecter.");
  if (
    accounts.some(
      (account, index) =>
        index !== accountIndex && account.profile.email.toLowerCase() === normalizedEmail,
    )
  ) {
    throw new Error("Un autre compte local utilise déjà cette adresse email.");
  }

  const updatedProfile: Me = {
    ...profile,
    email: normalizedEmail,
    profile_completed: profileCompleted(profile),
  };
  accounts[accountIndex] = { ...accounts[accountIndex], profile: updatedProfile };
  writeAccounts(accounts);
  writeValue(SESSION_KEY, String(updatedProfile.id));
}

export function signOut() {
  clearLocalAccounts();
}

export async function updateCurrentPassword(password: string) {
  if (password.length < 8) {
    throw new Error("Le mot de passe doit contenir au moins 8 caractères.");
  }
  const session = currentUser();
  if (!session) throw new Error("Aucune session locale active.");
  const accounts = readAccounts();
  const account = findAccountById(accounts, session.id);
  if (!account) throw new Error("Compte local introuvable.");
  const salt = randomBytes(16);
  account.passwordSalt = bytesToHex(salt);
  account.passwordHash = await hashPassword(password, salt);
  writeAccounts(accounts);
}

export async function resetPassword(email: string, password: string, role: Role) {
  if (password.length < 8) {
    throw new Error("Le mot de passe doit contenir au moins 8 caractères.");
  }
  const normalizedEmail = email.trim().toLowerCase();
  const accounts = readAccounts();
  const account = accounts.find(
    (candidate) =>
      candidate.profile.email.toLowerCase() === normalizedEmail && candidate.profile.role === role,
  );
  if (!account) throw new Error("Aucun compte local ne correspond à cette adresse et à ce profil.");
  const salt = randomBytes(16);
  account.passwordSalt = bytesToHex(salt);
  account.passwordHash = await hashPassword(password, salt);
  writeAccounts(accounts);
}

export function profileDetails(userId: string) {
  const profile = currentUser();
  if (!profile || String(profile.id) !== userId) {
    throw new Error("Compte local introuvable. Veuillez vous reconnecter.");
  }
  return {
    ...profile,
    full_name: profile.name ?? "",
    professional:
      profile.role === "professional"
        ? {
            specialty: profile.specialty ?? "",
            clinic_address: profile.clinic_address ?? "",
            clinic_phone: profile.clinic_phone ?? profile.phone ?? "",
            fee_dt: profile.fee_dt ?? 0,
            is_verified: profile.verification_status === "verified",
          }
        : null,
    verification:
      profile.role === "professional"
        ? {
            license_id: profile.license_id ?? "",
            document_path: null,
            status: profile.verification_status ?? "unverified",
          }
        : null,
  };
}

export function updateProfile(values: Partial<Me>): Me {
  const profile = currentUser();
  if (!profile) throw new Error("Session locale expirée, veuillez vous reconnecter.");
  const updatedProfile = { ...profile, ...values, id: profile.id, role: profile.role };
  setCurrentUser(updatedProfile);
  return currentUser() ?? updatedProfile;
}

export function clearLocalAccounts() {
  memoryStorage.clear();
  clearProfessionalDashboardMemory();
  resetMockSessionData();
}

export const localAuth = {
  register,
  login,
  currentUser,
  setCurrentUser,
  signOut,
  updateCurrentPassword,
  resetPassword,
  profileDetails,
  updateProfile,
};

export type { StoredAccount as LocalStoredAccount };
