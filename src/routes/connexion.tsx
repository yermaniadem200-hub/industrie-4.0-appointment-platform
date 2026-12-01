import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { AuthCard, Field, PasswordInput, RoleSelect } from "@/components/common";
import { PasswordOwl } from "@/components/PasswordOwl";
import { WelcomeGuide } from "@/components/WelcomeGuide";
import { api, homeFor } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Role } from "@/types";

export const Route = createFileRoute("/connexion")({
  head: () => ({
    meta: [
      { title: "Connexion — Prise de rendez-vous" },
      { name: "description", content: "Connectez-vous à votre espace client ou professionnel." },
      { property: "og:title", content: "Connexion — Prise de rendez-vous" },
      {
        property: "og:description",
        content: "Connectez-vous à votre espace client ou professionnel.",
      },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const [role, setRole] = useState<Role>("client");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { setMe } = useAuth();
  const navigate = useNavigate();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const me = await api.auth.login({ role, email, password });
      setMe(me);
      navigate({ to: me.profile_completed ? homeFor(me.role) : "/profil/completer" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Email ou mot de passe incorrect.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <AuthCard title="Connexion" className="pt-10 pb-28 sm:py-10">
        <form onSubmit={submit} className="space-y-4">
          <RoleSelect value={role} onChange={setRole} />
          <Field label="Email" id="email">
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
          <Field label="Mot de passe" id="password">
            <PasswordOwl watching={passwordVisible} />
            <PasswordInput
              id="password"
              value={password}
              onChange={setPassword}
              autoComplete="current-password"
              onVisibilityChange={setPasswordVisible}
            />
          </Field>
          {error && (
            <p className="text-sm text-primary" role="alert">
              {error}
            </p>
          )}
          <div className="text-right text-sm">
            <Link to="/mot-de-passe-oublie" className="text-primary underline">
              Mot de passe oublié ?
            </Link>
          </div>
          <button className="btn btn-primary w-full" disabled={busy}>
            {busy ? "Connexion…" : "Se connecter"}
          </button>
        </form>
        <p className="mt-5 text-center text-sm">
          Pas encore de compte ?{" "}
          <Link to="/inscription" className="font-semibold text-primary underline">
            S'inscrire
          </Link>
        </p>
        <div className="mt-5 rounded-lg bg-secondary p-3 text-xs text-muted-foreground">
          Comptes de démo : patient <strong>test.client@example.com</strong> / Client1234 · médecin{" "}
          <strong>test.prof@example.com</strong> / Prof1234
        </div>
      </AuthCard>
      <WelcomeGuide />
    </>
  );
}
