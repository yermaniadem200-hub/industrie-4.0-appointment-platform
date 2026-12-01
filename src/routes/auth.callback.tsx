import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

export const Route = createFileRoute("/auth/callback")({
  head: () => ({ meta: [{ title: "Authentification locale — Rendez-vous" }] }),
  component: AuthCallback,
});

function AuthCallback() {
  const navigate = useNavigate();

  useEffect(() => {
    navigate({ to: "/connexion", replace: true });
  }, [navigate]);

  return (
    <main
      className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center text-sm text-muted-foreground"
      role="status"
    >
      <p>La confirmation par email est désactivée en mode local.</p>
      <Link to="/connexion" className="font-semibold text-primary underline">
        Continuer vers la connexion
      </Link>
    </main>
  );
}
