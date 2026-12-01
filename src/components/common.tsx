import { Eye, EyeOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { AppointmentStatus, DayAvailability as Availability, Professional } from "@/types";
import { HexBadge } from "./HexBadge";
import { ThemeToggle } from "./ThemeToggle";

export const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

export function formatDate(d: string) {
  return new Date(`${d}T00:00:00`).toLocaleDateString("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function Field({
  label,
  id,
  error,
  children,
}: {
  label: string;
  id: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      {children}
      {error && (
        <p className="text-sm text-primary" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  onVisibilityChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete?: string;
  onVisibilityChange?: (visible: boolean) => void;
}) {
  const [show, setShow] = useState(false);
  function toggle() {
    const next = !show;
    setShow(next);
    onVisibilityChange?.(next);
  }
  return (
    <div className="relative">
      <input
        id={id}
        type={show ? "text" : "password"}
        className="field pr-10"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        required
      />
      <button
        type="button"
        onClick={toggle}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground"
        aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"}
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export function RoleSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: "client" | "professional") => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-semibold">Je suis</legend>
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            ["client", "Client"],
            ["professional", "Professionnel"],
          ] as const
        ).map(([v, l]) => (
          <label
            key={v}
            className={cn(
              "cursor-pointer rounded-md border px-3 py-2 text-center text-sm font-semibold",
              value === v ? "border-primary bg-accent text-accent-foreground" : "bg-background",
            )}
          >
            <input
              type="radio"
              name="role"
              value={v}
              checked={value === v}
              onChange={() => onChange(v)}
              className="sr-only"
            />
            {l}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AuthCard({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <main
      className={cn(
        "relative flex min-h-screen items-center justify-center bg-secondary px-4",
        className ?? "py-10",
      )}
    >
      <ThemeToggle className="absolute right-4 top-4" />
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-3">
          <HexBadge size="lg">RDV</HexBadge>
          <span className="font-display text-2xl font-bold">Prise de rendez-vous</span>
        </div>
        <div className="card-surface p-6">
          <h1 className="mb-5 text-2xl">{title}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}

export function canRemoveAppointment(status: AppointmentStatus) {
  return status === "confirmed" || status === "cancelled" || status === "reschedule_proposed";
}

export function StatusBadge({ status, date }: { status: AppointmentStatus; date?: string }) {
  const past =
    status === "confirmed" && Boolean(date && date < new Date().toISOString().slice(0, 10));
  const labels: Record<AppointmentStatus, [string, string]> = {
    pending: ["En attente", "bg-secondary text-foreground"],
    confirmed: ["Confirmé", "bg-accent text-accent-foreground"],
    rejected: ["Refusé", "bg-secondary text-muted-foreground"],
    reschedule_proposed: ["Report proposé", "bg-secondary text-foreground"],
    cancelled: ["Annulé", "bg-secondary text-muted-foreground line-through"],
    done: ["Terminé", "bg-secondary text-foreground"],
    completed: ["Terminé", "bg-secondary text-foreground"],
    archived: ["Archivé", "bg-secondary text-muted-foreground"],
    no_show: ["Absent", "bg-secondary text-muted-foreground"],
  };
  const [label, cls] = past ? ["Passé", "bg-secondary text-foreground"] : labels[status];
  return (
    <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold", cls)}>
      {label}
    </span>
  );
}

export function ProInfo({ pro }: { pro: Professional }) {
  return (
    <div className="space-y-4 text-sm">
      <div>
        <p className="font-display text-xl font-bold">{pro.name}</p>
        <p className="text-muted-foreground">{pro.specialty}</p>
      </div>
      <p>
        <span className="font-semibold">Adresse : </span>
        {pro.address}
      </p>
      <p>
        <span className="font-semibold">Téléphone : </span>
        <a className="underline" href={`tel:${pro.phone}`}>
          {pro.phone}
        </a>
      </p>
      {pro.availability && <Hours availability={pro.availability} />}
    </div>
  );
}

function Hours({ availability }: { availability: Availability[] }) {
  return (
    <div>
      <p className="mb-2 font-semibold">Horaires de travail</p>
      <ul className="space-y-1">
        {DAYS.map((d, i) => {
          const a = availability.find((x) => x.day_of_week === i);
          return (
            <li key={d} className="flex justify-between rounded bg-secondary px-2 py-1">
              <span>{d}</span>
              <span>
                {a?.enabled
                  ? a.periods.map((p) => `${p.start_time}–${p.end_time}`).join(", ")
                  : "Fermé"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PageTitle({
  n,
  children,
  action,
}: {
  n: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <HexBadge>{n}</HexBadge>
        <h1 className="text-2xl md:text-3xl">{children}</h1>
      </div>
      {action}
    </div>
  );
}
