import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { homeFor } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Prise de rendez-vous par chatbot" },
      {
        name: "description",
        content: "Prenez rendez-vous avec un professionnel en discutant avec notre assistant.",
      },
      { property: "og:title", content: "Prise de rendez-vous par chatbot" },
      {
        property: "og:description",
        content: "Prenez rendez-vous avec un professionnel en discutant avec notre assistant.",
      },
    ],
  }),
  component: Index,
});

function Index() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    refresh().then((me) => {
      if (!me) navigate({ to: "/connexion", replace: true });
      else if (!me.profile_completed) navigate({ to: "/profil/completer", replace: true });
      else navigate({ to: homeFor(me.role), replace: true });
    });
  }, [refresh, navigate]);
  return (
    <div
      className="flex min-h-screen items-center justify-center text-muted-foreground"
      role="status"
    >
      Chargement…
    </div>
  );
}
