import { createFileRoute } from "@tanstack/react-router";
import { AuthCard } from "@/components/common";
import { ProfileForm } from "@/components/ProfileForm";
import { ProtectedRoute } from "@/components/ProtectedRoute";

export const Route = createFileRoute("/profil/completer")({
  head: () => ({
    meta: [
      { title: "Compléter mon profil — Prise de rendez-vous" },
      { name: "description", content: "Renseignez vos informations pour finaliser votre compte." },
      { property: "og:title", content: "Compléter mon profil — Prise de rendez-vous" },
      {
        property: "og:description",
        content: "Renseignez vos informations pour finaliser votre compte.",
      },
    ],
  }),
  component: () => (
    <ProtectedRoute allowIncomplete>
      <AuthCard title="Mon profil">
        <ProfileForm />
      </AuthCard>
    </ProtectedRoute>
  ),
});
