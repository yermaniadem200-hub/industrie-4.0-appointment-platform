import { CalendarPlus } from "lucide-react";
import type { ReactNode } from "react";
import { icsHref } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Appointment } from "@/types";

function doctorLabel(name?: string) {
  const value = name?.trim();
  if (!value) return "Médecin";
  return /^dr\.?\s/i.test(value) ? value : `Dr. ${value}`;
}

function ticketDate(iso: string) {
  const date = new Date(`${iso}T00:00:00`);
  return {
    day: date.toLocaleDateString("fr-FR", { day: "numeric" }),
    rest: date.toLocaleDateString("fr-FR", { weekday: "long", month: "long", year: "numeric" }),
  };
}

export function AppointmentTicket({
  appointment,
  fallbackName,
  actions,
  className,
}: {
  appointment: Appointment;
  fallbackName?: string;
  actions?: ReactNode;
  className?: string;
}) {
  const when = ticketDate(appointment.date);
  const message = appointment.specialist_message?.trim();
  return (
    <article className={cn("appointment-ticket", className)}>
      <div className="px-4 pb-3 pt-4">
        <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          Rendez-vous confirmé
        </p>
        <div className="mt-2 flex items-end gap-3">
          <p className="font-display text-4xl leading-none">{when.day}</p>
          <div className="min-w-0 pb-0.5">
            <p className="capitalize leading-tight">{when.rest}</p>
            <p className="mt-0.5 text-sm font-semibold">
              {appointment.start_time}
              {appointment.end_time ? ` – ${appointment.end_time}` : ""}
            </p>
          </div>
        </div>
        <p className="mt-3 font-display text-lg leading-tight">
          {doctorLabel(appointment.professional_name ?? fallbackName)}
        </p>
        {message && (
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
            <span className="font-semibold text-foreground">Message du médecin. </span>
            {message}
          </p>
        )}
      </div>
      <div className="appointment-ticket__stub flex flex-wrap items-center gap-2 px-4 py-3">
        <a
          className="btn btn-primary h-9 px-3 text-xs"
          href={icsHref(appointment)}
          download={`rdv-${appointment.id}.ics`}
        >
          <CalendarPlus className="h-3.5 w-3.5" /> Ajouter à mon agenda
        </a>
        {actions}
      </div>
    </article>
  );
}
