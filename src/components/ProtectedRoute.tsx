import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { homeFor } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Role } from "@/types";

export function ProtectedRoute({
  role,
  children,
  allowIncomplete,
}: {
  role?: Role;
  children: ReactNode;
  allowIncomplete?: boolean;
}) {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [ok, setOk] = useState(false);

  useEffect(() => {
    let alive = true;
    refresh()
      .then((me) => {
        if (!alive) return undefined;
        if (!me) return navigate({ to: "/connexion" });
        if (!me.profile_completed && !allowIncomplete) return navigate({ to: "/profil/completer" });
        if (role && me.role !== role) return navigate({ to: homeFor(me.role) });
        setOk(true);
        return undefined;
      })
      .catch(() => {
        if (alive) void navigate({ to: "/connexion" });
      });
    return () => {
      alive = false;
    };
  }, [refresh, navigate, role, allowIncomplete]);

  if (!ok)
    return (
      <div
        className="flex min-h-[50vh] items-center justify-center text-muted-foreground"
        role="status"
      >
        Chargement…
      </div>
    );
  return <>{children}</>;
}
