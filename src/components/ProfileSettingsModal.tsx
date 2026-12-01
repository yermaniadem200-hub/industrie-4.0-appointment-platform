import { useEffect, useState, type FormEvent } from "react";
import { BadgeCheck, FileUp, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Field, PasswordInput } from "@/components/common";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/lib/auth";
import type { Me, Role } from "@/types";

type ProfileSettings = {
  name: string;
  email: string;
  phone: string;
  smsNotifications: boolean;
  emailNotifications: boolean;
  specialty: string;
  clinicAddress: string;
  clinicPhone: string;
  fee: string;
  licenseId: string;
};

function settingsFromUser(me: ReturnType<typeof useAuth>["me"]): ProfileSettings {
  return {
    name: me?.name ?? "",
    email: me?.email ?? "",
    phone: me?.phone ?? "",
    smsNotifications: me?.sms_notifications ?? true,
    emailNotifications: me?.email_notifications ?? true,
    specialty: me?.specialty ?? "",
    clinicAddress: me?.clinic_address ?? "",
    clinicPhone: me?.clinic_phone ?? me?.phone ?? "",
    fee: String(me?.fee_dt ?? 0),
    licenseId: me?.license_id ?? "",
  };
}

export function ProfileSettingsModal({
  open,
  onClose,
  role,
}: {
  open: boolean;
  onClose: () => void;
  role: Role;
}) {
  const { me, setMe } = useAuth();
  const isPro = role === "professional";
  const [settings, setSettings] = useState(() => settingsFromUser(me));
  const [proof, setProof] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [verificationStatus, setVerificationStatus] = useState<
    NonNullable<Me["verification_status"]>
  >(me?.verification_status ?? "unverified");

  useEffect(() => {
    if (!open) return;
    setSettings(settingsFromUser(me));
    setProof(null);
    setVerificationStatus(me?.verification_status ?? "unverified");
  }, [open, me]);

  function updateSetting<Key extends keyof ProfileSettings>(key: Key, value: ProfileSettings[Key]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const phone = settings.phone.replace(/\D/g, "");
    const clinicPhone = settings.clinicPhone.replace(/\D/g, "");

    if (!settings.name.trim() || !settings.email.trim()) {
      toast.error("Veuillez saisir votre nom et votre adresse email.");
      return;
    }
    if (!/^\d{8}$/.test(phone) || (isPro && !/^\d{8}$/.test(clinicPhone))) {
      toast.error("Les numéros tunisiens doivent contenir 8 chiffres après l'indicatif +216.");
      return;
    }
    if (
      isPro &&
      (!settings.specialty.trim() ||
        !settings.clinicAddress.trim() ||
        !Number.isFinite(Number(settings.fee)) ||
        Number(settings.fee) < 0)
    ) {
      toast.error("Vérifiez la spécialité, l'adresse et les honoraires du cabinet.");
      return;
    }

    try {
      if (me) {
        setMe({
          ...me,
          name: settings.name.trim(),
          email: settings.email.trim(),
          phone,
          sms_notifications: settings.smsNotifications,
          email_notifications: settings.emailNotifications,
          ...(isPro
            ? {
                specialty: settings.specialty.trim(),
                clinic_address: settings.clinicAddress.trim(),
                clinic_phone: clinicPhone,
                fee_dt: Number(settings.fee),
                license_id: settings.licenseId.trim(),
                verification_status: verificationStatus,
              }
            : {}),
        });
      }
      toast.success("Profil enregistré dans ce navigateur.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Impossible d'enregistrer le profil local.",
      );
    }
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 8) {
      toast.error("Le mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (password !== passwordConfirmation) {
      toast.error("Les mots de passe ne correspondent pas.");
      return;
    }
    try {
      await api.auth.updatePassword(password);
      setPassword("");
      setPasswordConfirmation("");
      toast.success("Mot de passe local modifié.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Impossible de modifier le mot de passe local.",
      );
    }
  }

  function handleProofChange(file: File | undefined) {
    if (!file) {
      setProof(null);
      return;
    }
    const allowedTypes = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type) || file.size > 10 * 1024 * 1024) {
      toast.error("Formats acceptés : PDF, JPG, PNG ou WEBP (10 Mo maximum).");
      setProof(null);
      return;
    }
    setProof(file);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isPro ? "Paramètres du profil & Vérification" : "Mon Profil"}
      wide
    >
      <div className="space-y-5">
        <p className="rounded-lg bg-accent px-4 py-3 text-sm leading-relaxed text-accent-foreground">
          Vos modifications sont enregistrées dans le stockage local de ce navigateur. Aucune
          vérification ni aucun email n'est envoyé.
        </p>
        <form onSubmit={submitProfile} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nom complet" id="settings-name">
              <input
                id="settings-name"
                className="field"
                value={settings.name}
                onChange={(event) => updateSetting("name", event.target.value)}
                autoComplete="name"
                required
              />
            </Field>
            <Field label="Email" id="settings-email">
              <input
                id="settings-email"
                type="email"
                className="field"
                value={settings.email}
                onChange={(event) => updateSetting("email", event.target.value)}
                autoComplete="email"
                required
              />
            </Field>
            <Field label="Téléphone (+216)" id="settings-phone">
              <div className="flex">
                <span className="inline-flex items-center rounded-l-md border border-r-0 bg-secondary px-3 text-sm text-muted-foreground">
                  +216
                </span>
                <input
                  id="settings-phone"
                  className="field rounded-l-none"
                  inputMode="numeric"
                  maxLength={8}
                  value={settings.phone}
                  onChange={(event) =>
                    updateSetting("phone", event.target.value.replace(/\D/g, "").slice(0, 8))
                  }
                  autoComplete="tel-national"
                  required
                />
              </div>
            </Field>
            {!isPro && (
              <fieldset className="flex flex-col gap-2 rounded-lg border p-3">
                <legend className="px-1 text-sm font-semibold">Canaux de notification</legend>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={settings.smsNotifications}
                    onChange={(event) => updateSetting("smsNotifications", event.target.checked)}
                    className="accent-primary"
                  />{" "}
                  SMS
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={settings.emailNotifications}
                    onChange={(event) => updateSetting("emailNotifications", event.target.checked)}
                    className="accent-primary"
                  />{" "}
                  Email
                </label>
              </fieldset>
            )}
            {isPro && (
              <>
                <Field label="Spécialité" id="settings-specialty">
                  <input
                    id="settings-specialty"
                    className="field"
                    value={settings.specialty}
                    onChange={(event) => updateSetting("specialty", event.target.value)}
                    required
                  />
                </Field>
                <Field label="Téléphone du cabinet (+216)" id="settings-clinic-phone">
                  <div className="flex">
                    <span className="inline-flex items-center rounded-l-md border border-r-0 bg-secondary px-3 text-sm text-muted-foreground">
                      +216
                    </span>
                    <input
                      id="settings-clinic-phone"
                      className="field rounded-l-none"
                      inputMode="numeric"
                      maxLength={8}
                      value={settings.clinicPhone}
                      onChange={(event) =>
                        updateSetting(
                          "clinicPhone",
                          event.target.value.replace(/\D/g, "").slice(0, 8),
                        )
                      }
                      autoComplete="tel-national"
                      required
                    />
                  </div>
                </Field>
                <Field label="Adresse du cabinet" id="settings-address">
                  <input
                    id="settings-address"
                    className="field"
                    value={settings.clinicAddress}
                    onChange={(event) => updateSetting("clinicAddress", event.target.value)}
                    autoComplete="street-address"
                    required
                  />
                </Field>
                <Field label="Honoraires de consultation (DT)" id="settings-fee">
                  <input
                    id="settings-fee"
                    type="number"
                    min="0"
                    step="0.5"
                    className="field"
                    value={settings.fee}
                    onChange={(event) => updateSetting("fee", event.target.value)}
                    required
                  />
                </Field>
              </>
            )}
          </div>
          <button className="btn btn-primary w-full">Enregistrer les modifications</button>
        </form>

        {isPro ? (
          <section className="flex flex-col gap-4 border-t pt-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold">Vérification professionnelle</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Les informations de licence sont enregistrées localement. Le document choisi reste
                  temporaire dans cette fenêtre et n'est ni transmis ni sauvegardé.
                </p>
              </div>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${verificationStatus === "verified" ? "bg-emerald-50 text-emerald-800" : "bg-accent text-accent-foreground"}`}
              >
                {verificationStatus === "verified" ? (
                  <>
                    <BadgeCheck className="size-3.5" /> Compte vérifié
                  </>
                ) : verificationStatus === "pending" ? (
                  <>
                    <ShieldCheck className="size-3.5" /> En cours de vérification
                  </>
                ) : verificationStatus === "rejected" ? (
                  <>
                    <ShieldCheck className="size-3.5" /> Vérification refusée
                  </>
                ) : (
                  <>
                    <ShieldCheck className="size-3.5" /> Non vérifié
                  </>
                )}
              </span>
            </div>
            <Field
              label="N° d'inscription à l'Ordre des Médecins / Patente"
              id="verification-license"
            >
              <input
                id="verification-license"
                className="field"
                value={settings.licenseId}
                onChange={(event) => updateSetting("licenseId", event.target.value)}
              />
            </Field>
            <Field
              label="Attestation ou diplôme (PDF, JPG, PNG, WEBP · 10 Mo max.)"
              id="verification-proof"
            >
              <input
                id="verification-proof"
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                className="field file:mr-3 file:rounded file:border-0 file:bg-secondary file:px-3 file:py-1 file:text-sm"
                onChange={(event) => handleProofChange(event.target.files?.[0])}
              />
              <span className="sr-only">Sélectionner un justificatif de vérification</span>
            </Field>
            {proof && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <FileUp className="size-4" />
                Document sélectionné : {proof.name}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              La sélection du fichier ne l'envoie pas et ne modifie pas le statut de vérification.
            </p>
          </section>
        ) : (
          <form onSubmit={submitPassword} className="flex flex-col gap-4 border-t pt-5">
            <div>
              <h3 className="font-display text-lg font-bold">Sécurité</h3>
              <p className="text-sm text-muted-foreground">
                Le mot de passe est modifié dans le stockage local du navigateur, sans appel à un
                service de compte.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nouveau mot de passe" id="settings-password">
                <PasswordInput
                  id="settings-password"
                  value={password}
                  onChange={setPassword}
                  autoComplete="new-password"
                />
              </Field>
              <Field label="Confirmer le mot de passe" id="settings-password-confirm">
                <PasswordInput
                  id="settings-password-confirm"
                  value={passwordConfirmation}
                  onChange={setPasswordConfirmation}
                  autoComplete="new-password"
                />
              </Field>
            </div>
            <button className="btn btn-outline w-full" disabled={!password}>
              Modifier le mot de passe
            </button>
          </form>
        )}
      </div>
    </Modal>
  );
}
