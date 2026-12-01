import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { api, homeFor } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Field } from "./common";

export function ProfileForm() {
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  const isPro = me?.role === "professional";
  const [f, setF] = useState({
    name: me?.name ?? "",
    phone: me?.phone ?? "",
    specialty: me?.specialty ?? "",
    address: me?.clinic_address ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (f.name.trim().length < 3) err.name = "Veuillez saisir votre nom complet.";
    if (!/^\d{8}$/.test(f.phone)) err.phone = "Le téléphone doit contenir exactement 8 chiffres.";
    if (isPro && !f.specialty.trim()) err.specialty = "La spécialité est requise.";
    if (isPro && !f.address.trim()) err.address = "L'adresse est requise.";
    setErrors(err);
    if (Object.keys(err).length) return;
    setBusy(true);
    try {
      const updated = await api.profile.update(isPro ? f : { name: f.name, phone: f.phone });
      setMe(updated);
      toast.success("Profil enregistré");
      navigate({ to: homeFor(updated.role) });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Impossible d'enregistrer le profil local.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Nom complet" id="name" error={errors.name}>
        <input
          id="name"
          className="field"
          value={f.name}
          onChange={set("name")}
          autoComplete="name"
        />
      </Field>
      {isPro && (
        <>
          <Field label="Spécialité" id="specialty" error={errors.specialty}>
            <input
              id="specialty"
              className="field"
              value={f.specialty}
              onChange={set("specialty")}
            />
          </Field>
          <Field label="Adresse" id="address" error={errors.address}>
            <input
              id="address"
              className="field"
              value={f.address}
              onChange={set("address")}
              autoComplete="street-address"
            />
          </Field>
        </>
      )}
      <Field label="Téléphone (8 chiffres)" id="phone" error={errors.phone}>
        <input
          id="phone"
          className="field"
          inputMode="numeric"
          maxLength={8}
          value={f.phone}
          onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, "") })}
          autoComplete="tel"
        />
      </Field>
      <button className="btn btn-primary w-full" disabled={busy}>
        {busy ? "Enregistrement…" : "Enregistrer"}
      </button>
    </form>
  );
}
