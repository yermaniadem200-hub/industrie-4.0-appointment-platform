import { createFileRoute } from "@tanstack/react-router";
import { ClientDashboard } from "@/components/ClientDashboard";

export const Route = createFileRoute("/client")({
  head: () => ({
    meta: [
      { title: "Mon espace — Prise de rendez-vous" },
      { name: "description", content: "Votre espace personnel." },
      { property: "og:title", content: "Mon espace" },
      { property: "og:description", content: "Votre espace personnel." },
    ],
  }),
  component: ClientDashboard,
});
