import { createFileRoute, Link } from "@tanstack/react-router";
import { AuthCard } from "@/components/common";

export const Route = createFileRoute("/reinitialiser/$token")({
  head: () => ({
    meta: [
      { title: "Nouveau mot de passe — Prise de rendez-vous" },
      { name: "description", content: "Réinitialisation locale des mots de passe de test." },
      { property: "og:title", content: "Nouveau mot de passe — Prise de rendez-vous" },
      { property: "og:description", content: "Réinitialisation locale des mots de passe de test." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPage,
});

function ResetPage() {
  return (
    <AuthCard title="Réinitialisation locale">
      <p className="text-sm leading-relaxed text-muted-foreground">
        Les liens de réinitialisation par email ne sont pas utilisés en mode local. Vous pouvez
        choisir un nouveau mot de passe directement depuis le formulaire de mot de passe oublié.
      </p>
      <Link to="/mot-de-passe-oublie" className="btn btn-primary mt-5 w-full">
        Réinitialiser localement
      </Link>
    </AuthCard>
  );
}
