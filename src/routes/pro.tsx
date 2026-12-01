import { createFileRoute } from "@tanstack/react-router";
import { ProfessionalDashboard } from "@/components/ProfessionalDashboard";

export const Route = createFileRoute("/pro")({
  head: () => ({
    meta: [
      { title: "Mon espace — Prise de rendez-vous" },
      { name: "description", content: "Votre espace personnel." },
      { property: "og:title", content: "Mon espace" },
      { property: "og:description", content: "Votre espace personnel." },
    ],
  }),
  component: ProfessionalDashboard,
});
