import { createElement, useEffect, useRef } from "react";
import { toast } from "sonner";
import { formatDate } from "@/components/common";
import { MascotOwl, type MascotMood } from "@/components/MascotOwl";
import { playChime } from "@/lib/chime";
import type { Appointment, AppointmentStatus } from "@/types";

const DURATION = 4500;

function announce(
  mood: MascotMood,
  message: string,
  kind: "success" | "info",
  description?: string,
  check = false,
) {
  playChime(mood);
  const options = {
    duration: description ? 6500 : DURATION,
    description,
    icon: createElement(MascotOwl, { mood, check, className: "h-9 w-9" }),
  };
  if (kind === "success") toast.success(message, options);
  else toast.info(message, options);
}

function doctorMessage(appointment: Appointment) {
  const text = appointment.specialist_message?.trim();
  return text || undefined;
}

export function notifyBookingSent() {
  announce("attentive", "Demande de rendez-vous envoyée avec succès", "success");
}

export function notifyPatientChange(before: AppointmentStatus, appointment: Appointment) {
  const when = `${formatDate(appointment.date)} à ${appointment.start_time}`;
  if (before === "pending" && appointment.status === "confirmed") {
    announce("happy", `Votre rendez-vous du ${when} a été confirmé !`, "success", undefined, true);
    return;
  }
  if (
    before === "pending" &&
    (appointment.status === "cancelled" || appointment.status === "rejected")
  ) {
    announce(
      "gentle",
      `Votre rendez-vous du ${when} a été refusé.`,
      "info",
      doctorMessage(appointment),
    );
    return;
  }
  if (
    (before === "pending" || before === "confirmed") &&
    appointment.status === "reschedule_proposed"
  ) {
    const proposed = appointment.proposed_date
      ? `${formatDate(appointment.proposed_date)} à ${appointment.proposed_start_time ?? ""}`.trim()
      : "";
    announce(
      "gentle",
      proposed
        ? `Votre rendez-vous du ${when} est reporté au ${proposed}.`
        : `Votre rendez-vous du ${when} a été reporté.`,
      "info",
      doctorMessage(appointment),
    );
  }
}

export function doctorAlertMood(
  previous: Map<string, AppointmentStatus> | null,
  appointments: Appointment[],
): MascotMood | null {
  if (!previous) return null;
  const found = new Set<MascotMood>();
  for (const item of appointments) {
    const before = previous.get(String(item.id));
    if (!before && item.status === "pending") found.add("attentive");
    else if (before === "reschedule_proposed" && item.status === "confirmed") found.add("happy");
    else if (
      before === "reschedule_proposed" &&
      (item.status === "cancelled" || item.status === "rejected")
    ) {
      found.add("gentle");
    }
  }
  if (found.has("happy")) return "happy";
  if (found.has("attentive")) return "attentive";
  if (found.has("gentle")) return "gentle";
  return null;
}

export function useAppointmentStatusToasts(appointments: Appointment[] | undefined) {
  const seen = useRef<Map<string, AppointmentStatus> | null>(null);

  useEffect(() => {
    if (!appointments) return;
    const previous = seen.current;
    if (previous) {
      for (const item of appointments) {
        const before = previous.get(String(item.id));
        if (before) notifyPatientChange(before, item);
      }
    }
    seen.current = new Map(appointments.map((item) => [String(item.id), item.status]));
  }, [appointments]);
}
