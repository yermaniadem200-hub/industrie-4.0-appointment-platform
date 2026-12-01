import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { AuthCard, Field, PasswordInput, RoleSelect } from "@/components/common";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Role } from "@/types";

export const Route = createFileRoute("/inscription")({
  head: () => ({
    meta: [
      { title: "Inscription — Prise de rendez-vous" },
      { name: "description", content: "Créez votre compte client ou professionnel." },
      { property: "og:title", content: "Inscription — Prise de rendez-vous" },
      { property: "og:description", content: "Créez votre compte client ou professionnel." },
    ],
  }),
  component: RegisterPage,
});

function RegisterPage() {
  const [role, setRole] = useState<Role>("client");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const { setMe } = useAuth();
  const navigate = useNavigate();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (password.length < 8) err.password = "Au moins 8 caractères.";
    if (password !== confirm) err.confirm = "Les mots de passe ne correspondent pas.";
    setErrors(err);
    if (Object.keys(err).length) return;
    setSubmitError("");
    setBusy(true);
    try {
      const me = await api.auth.register({ role, email, password });
      setMe(me);
      navigate({ to: "/profil/completer" });
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : "Impossible de créer le compte local.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Inscription">
      <form onSubmit={submit} className="space-y-4">
        <RoleSelect value={role} onChange={setRole} />
        <Field label="Email" id="email" error={errors.email}>
          <input
            id="email"
            type="email"
            className="field"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </Field>
        <Field label="Mot de passe" id="password" error={errors.password}>
          <PasswordInput
            id="password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
          />
        </Field>
        <Field label="Confirmer le mot de passe" id="confirm" error={errors.confirm}>
          <PasswordInput
            id="confirm"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
          />
        </Field>
        {submitError && (
          <p role="alert" className="text-sm text-primary">
            {submitError}
          </p>
        )}
        <button className="btn btn-primary w-full" disabled={busy}>
          {busy ? "Création…" : "Créer mon compte"}
        </button>
      </form>
      <p className="mt-5 text-center text-sm">
        Déjà inscrit ?{" "}
        <Link to="/connexion" className="font-semibold text-primary underline">
          Se connecter
        </Link>
      </p>
    </AuthCard>
  );
}
