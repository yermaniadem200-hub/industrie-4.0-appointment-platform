import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { AuthCard, Field, PasswordInput, RoleSelect } from "@/components/common";
import { api } from "@/lib/api";
import type { Role } from "@/types";

export const Route = createFileRoute("/mot-de-passe-oublie")({
  head: () => ({
    meta: [
      { title: "Mot de passe oublié — Prise de rendez-vous" },
      {
        name: "description",
        content: "Réinitialisez le mot de passe de votre compte local de test.",
      },
      { property: "og:title", content: "Mot de passe oublié — Prise de rendez-vous" },
      {
        property: "og:description",
        content: "Réinitialisez le mot de passe de votre compte local de test.",
      },
    ],
  }),
  component: ForgotPage,
});

function ForgotPage() {
  const [role, setRole] = useState<Role>("client");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 8) return setError("Au moins 8 caractères.");
    if (password !== confirm) return setError("Les mots de passe ne correspondent pas.");
    setBusy(true);
    try {
      await api.auth.resetPassword({ role, email, password });
      navigate({ to: "/connexion" });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Impossible de réinitialiser ce compte local.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Mot de passe oublié">
      <form onSubmit={submit} className="space-y-4">
        <RoleSelect value={role} onChange={setRole} />
        <Field label="Email du compte" id="email">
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
        <Field label="Nouveau mot de passe" id="password">
          <PasswordInput
            id="password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
          />
        </Field>
        <Field label="Confirmer le mot de passe" id="confirm">
          <PasswordInput
            id="confirm"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
          />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-primary">
            {error}
          </p>
        )}
        <button className="btn btn-primary w-full" disabled={busy}>
          {busy ? "Modification…" : "Réinitialiser localement"}
        </button>
      </form>
      <p className="mt-5 text-center text-sm">
        <Link to="/connexion" className="text-primary underline">
          Retour à la connexion
        </Link>
      </p>
    </AuthCard>
  );
}
