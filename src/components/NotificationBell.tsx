import { Bell, Check, LogOut, Trash2 } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MascotOwl, type MascotMood } from "@/components/MascotOwl";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { doctorAlertMood } from "@/lib/booking-toasts";
import { playChime } from "@/lib/chime";
import { dashboardData } from "@/lib/dashboard-data";
import { displayError } from "@/lib/supabase";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import type { AppointmentStatus, Role } from "@/types";

export function NotificationBell() {
  const { me } = useAuth();
  const queryClient = useQueryClient();
  const userId = String(me?.id ?? "");
  const key = ["notifications", userId] as const;
  const isDoctor = me?.role === "professional";
  const notifications = useQuery({
    queryKey: key,
    queryFn: () => api.notifications.list(),
    enabled: Boolean(userId),
    refetchInterval: isDoctor ? 4_000 : false,
    refetchOnWindowFocus: true,
  });
  const unread = notifications.data?.filter((item) => !item.read).length ?? 0;
  const [alert, setAlert] = useState<MascotMood | null>(null);
  const [burst, setBurst] = useState(0);
  const seenAppointments = useRef<Map<string, AppointmentStatus> | null>(null);
  const previousUnread = useRef<number | null>(null);
  const lastChime = useRef(0);

  function ring(mood: MascotMood) {
    setAlert(mood);
    setBurst((value) => value + 1);
    const now = Date.now();
    if (now - lastChime.current < 2500) return;
    lastChime.current = now;
    playChime(mood);
  }
  const doctorAppointments = useQuery({
    queryKey: ["appointments", "professional", userId],
    queryFn: () => api.appointments.list(),
    enabled: isDoctor && Boolean(userId),
    refetchInterval: isDoctor ? 10_000 : false,
  });

  useEffect(() => {
    if (!isDoctor) return;
    const rows = doctorAppointments.data;
    if (!rows) return;
    const mood = doctorAlertMood(seenAppointments.current, rows);
    seenAppointments.current = new Map(rows.map((item) => [String(item.id), item.status]));
    if (!mood) return;
    if (mood === "attentive") void queryClient.invalidateQueries({ queryKey: key });
    ring(mood);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctorAppointments.data, isDoctor, queryClient, userId]);

  useEffect(() => {
    if (!isDoctor || !notifications.isSuccess) return;
    const before = previousUnread.current;
    previousUnread.current = unread;
    if (before !== null && unread > before) ring("attentive");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread, isDoctor, notifications.isSuccess]);

  useEffect(() => {
    if (!alert) return;
    const timer = window.setTimeout(() => setAlert(null), 2800);
    return () => window.clearTimeout(timer);
  }, [alert, burst]);

  const markRead = useMutation({
    mutationFn: (id: number) => api.notifications.markRead(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<typeof notifications.data>(key);
      queryClient.setQueryData(key, (items: typeof notifications.data) =>
        items?.map((item) => (item.id === id ? { ...item, read: true } : item)),
      );
      return { previous };
    },
    onError: (error, _id, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
      toast.error(displayError(error, "Impossible de marquer cette notification comme lue."));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  const clear = useMutation({
    mutationFn: () => api.notifications.clear(),
    onSuccess: () => {
      queryClient.setQueryData(key, []);
      toast.success("Notifications effacées");
    },
    onError: (error) => toast.error(displayError(error, "Impossible d'effacer les notifications.")),
  });

  return (
    <details
      className="group relative"
      onToggle={(event) => {
        if (event.currentTarget.open) void notifications.refetch();
      }}
    >
      <summary
        className="relative flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full border bg-background text-muted-foreground transition hover:bg-secondary [&::-webkit-details-marker]:hidden"
        aria-label={`Notifications, ${unread} non lue${unread > 1 ? "s" : ""}`}
      >
        {alert && (
          <span
            key={`owl-${burst}`}
            className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2"
          >
            <MascotOwl mood={alert} className="h-9 w-9 drop-shadow" />
          </span>
        )}
        <span key={`bell-${burst}`} className={cn("inline-flex", burst > 0 && "bell-alert")}>
          <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
        </span>
        {unread > 0 && (
          <span
            key={unread}
            className="bell-badge absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </summary>
      <section
        className="absolute right-0 top-12 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-xl border bg-popover p-3 text-popover-foreground shadow-xl"
        aria-label="Centre de notifications"
      >
        <div className="mb-2 flex items-center justify-between gap-3 border-b pb-3">
          <h2 className="font-display text-lg font-bold">Notifications</h2>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-secondary disabled:opacity-50"
            disabled={!notifications.data?.length || clear.isPending}
            onClick={() => clear.mutate()}
          >
            <Trash2 className="h-3.5 w-3.5" /> Tout effacer
          </button>
        </div>
        {notifications.isLoading ? (
          <p className="py-5 text-center text-sm text-muted-foreground">Chargement…</p>
        ) : notifications.isError ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Impossible de charger les notifications.
          </p>
        ) : notifications.data?.length ? (
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {notifications.data.map((item) => (
              <li
                key={item.id}
                className={`flex items-start gap-2 rounded-lg p-2.5 text-sm ${item.read ? "text-muted-foreground" : "bg-accent/70"}`}
              >
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.read ? "bg-border" : "bg-primary"}`}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p>{item.text}</p>
                  <time
                    className="mt-1 block text-xs text-muted-foreground"
                    dateTime={item.created_at}
                  >
                    {new Date(item.created_at).toLocaleString("fr-FR", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                </div>
                {!item.read && (
                  <button
                    type="button"
                    className="rounded p-1 text-primary hover:bg-background"
                    aria-label="Marquer comme lue"
                    onClick={() => markRead.mutate(item.id)}
                  >
                    <Check className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Vous êtes à jour. Aucune notification.
          </p>
        )}
      </section>
    </details>
  );
}

export function DashboardHeader({ role, onSettings }: { role: Role; onSettings: () => void }) {
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const title = role === "client" ? "Espace client" : "Espace professionnel";

  function logout() {
    try {
      setMe(null);
      queryClient.clear();
      void navigate({ to: "/connexion", replace: true });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Impossible de fermer la session locale.",
      );
    }
  }

  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div>
          <p className="font-display text-lg font-bold text-primary">Rendez-vous</p>
          <p className="text-xs text-muted-foreground">{title}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden max-w-48 truncate text-sm font-medium sm:inline">
            {me?.name || me?.email}
          </span>
          <ThemeToggle />
          <NotificationBell />
          <button
            type="button"
            className="btn btn-outline h-10 px-3"
            onClick={onSettings}
            aria-label="Ouvrir les paramètres du profil"
          >
            Paramètres
          </button>
          <button type="button" className="btn btn-outline h-10 px-3" onClick={logout}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Déconnexion</span>
            <span className="sr-only sm:hidden">Déconnexion</span>
          </button>
        </div>
      </div>
    </header>
  );
}

export function useAppointmentsRealtime(role: Role) {
  const { me } = useAuth();
  const queryClient = useQueryClient();
  const userId = String(me?.id ?? "");
  useEffect(() => {
    if (!userId) return;
    return dashboardData.subscribe(userId, role, (table) => {
      if (table === "appointments")
        void queryClient.invalidateQueries({ queryKey: ["appointments"] });
      if (table === "notifications")
        void queryClient.invalidateQueries({ queryKey: ["notifications", userId] });
    });
  }, [queryClient, role, userId]);
}
