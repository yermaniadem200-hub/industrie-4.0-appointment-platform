import { useMemo, useState } from "react";
import { CalendarDays, Check, Clock3, Inbox, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BlockedSlotsPanel } from "@/components/BlockedSlotsPanel";
import { DashboardHeader, useAppointmentsRealtime } from "@/components/NotificationBell";
import { ProfileSettingsModal } from "@/components/ProfileSettingsModal";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { Field, StatusBadge, canRemoveAppointment, formatDate } from "@/components/common";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import type { Appointment } from "@/types";

function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function ProfessionalHome() {
  const { me } = useAuth();
  const userId = String(me?.id ?? "");
  const queryClient = useQueryClient();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reschedulingAppointment, setReschedulingAppointment] = useState<Appointment | null>(null);
  const [refusingAppointment, setRefusingAppointment] = useState<Appointment | null>(null);
  const [doctorMessage, setDoctorMessage] = useState("");
  const [proposedDate, setProposedDate] = useState(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return localDateString(tomorrow);
  });
  const [proposedTime, setProposedTime] = useState("10:00");
  const [savingId, setSavingId] = useState<string | null>(null);

  const appointmentsQuery = useQuery({
    queryKey: ["appointments", "professional", userId],
    queryFn: () => api.appointments.list(),
    enabled: Boolean(userId),
  });
  useAppointmentsRealtime("professional");

  const appointments = appointmentsQuery.data ?? [];
  const incoming = useMemo(
    () =>
      appointments
        .filter((item) => ["pending", "reschedule_proposed"].includes(item.status))
        .sort((left, right) =>
          `${left.date}${left.start_time}`.localeCompare(`${right.date}${right.start_time}`),
        ),
    [appointments],
  );
  const confirmed = useMemo(
    () =>
      appointments
        .filter((item) => item.status === "confirmed" && item.date >= localDateString())
        .sort((left, right) =>
          `${left.date}${left.start_time}`.localeCompare(`${right.date}${right.start_time}`),
        ),
    [appointments],
  );
  const cancelled = useMemo(
    () =>
      appointments
        .filter((item) => item.status === "cancelled")
        .sort((left, right) =>
          `${right.date}${right.start_time}`.localeCompare(`${left.date}${left.start_time}`),
        ),
    [appointments],
  );

  async function removeAppointment(appointment: Appointment) {
    setSavingId(String(appointment.id));
    try {
      await api.appointments.archive(String(appointment.id));
      await queryClient.invalidateQueries({ queryKey: ["appointments"] });
      toast.success("Rendez-vous supprimé.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Impossible de supprimer ce rendez-vous.",
      );
    } finally {
      setSavingId(null);
    }
  }

  async function respondToAppointment(appointment: Appointment, next: "confirmed" | "cancelled") {
    setSavingId(String(appointment.id));
    try {
      if (next === "confirmed") await api.appointments.confirm(String(appointment.id));
      else await api.appointments.cancel(String(appointment.id));
      await queryClient.invalidateQueries({ queryKey: ["appointments"] });
      toast.success(next === "confirmed" ? "Rendez-vous confirmé." : "Demande annulée.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Impossible de mettre à jour cette demande.",
      );
    } finally {
      setSavingId(null);
    }
  }

  function openReschedule(appointment: Appointment) {
    setDoctorMessage("");
    setReschedulingAppointment(appointment);
    setProposedDate(appointment.date);
    setProposedTime(appointment.start_time.slice(0, 5));
  }

  function openRefuse(appointment: Appointment) {
    setDoctorMessage("");
    setRefusingAppointment(appointment);
  }

  async function refuseAppointment() {
    if (!refusingAppointment) return;
    setSavingId(String(refusingAppointment.id));
    try {
      await api.appointments.cancel(String(refusingAppointment.id), doctorMessage);
      await queryClient.invalidateQueries({ queryKey: ["appointments"] });
      toast.success("Demande refusée.");
      setRefusingAppointment(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible de refuser cette demande.");
    } finally {
      setSavingId(null);
    }
  }

  async function proposeNewAppointmentTime() {
    if (!reschedulingAppointment || !proposedDate || !proposedTime) return;
    setSavingId(String(reschedulingAppointment.id));
    try {
      await api.appointments.proposeReschedule(String(reschedulingAppointment.id), {
        proposed_date: proposedDate,
        proposed_start_time: proposedTime.slice(0, 5),
        message: doctorMessage.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ["appointments"] });
      toast.success("Proposition envoyée au patient.");
      setReschedulingAppointment(null);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Impossible de reporter ce rendez-vous.",
      );
    } finally {
      setSavingId(null);
    }
  }

  return (
    <>
      <DashboardHeader role="professional" onSettings={() => setSettingsOpen(true)} />
      <main className="mx-auto max-w-5xl px-4 py-7 sm:px-6">
        <header className="mb-6">
          <p className="mb-1 text-xs font-bold uppercase tracking-[0.2em] text-primary">
            Espace professionnel
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Bonjour{me?.name ? `, ${me.name}` : ""}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Bloquez vos indisponibilités, puis acceptez ou refusez les demandes de rendez-vous en
            attente.
          </p>
        </header>

        <BlockedSlotsPanel />

        <section
          className="mt-5 overflow-hidden rounded-xl border bg-card shadow-soft"
          data-section="pending-appointments"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 sm:px-6">
            <div>
              <h2 className="font-display text-xl font-bold">Demandes de rendez-vous entrantes</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {me?.specialty ? `${me.specialty} · ` : ""}Répondez directement depuis ce panneau.
              </p>
            </div>
            <span className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">
              {incoming.length} en attente
            </span>
          </div>

          {appointmentsQuery.isLoading ? (
            <p className="p-6 text-sm text-muted-foreground">Chargement des demandes…</p>
          ) : incoming.length ? (
            <ul className="divide-y">
              {incoming.map((appointment) => (
                <li
                  key={appointment.id}
                  className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                >
                  <div className="min-w-0">
                    <p className="font-semibold">{appointment.client_name}</p>
                    <p className="mt-0.5 text-sm capitalize text-muted-foreground">
                      {formatDate(appointment.date)} à {appointment.start_time}
                    </p>
                    {appointment.proposed_date && appointment.proposed_start_time && (
                      <p className="mt-1 text-xs font-medium text-primary">
                        Créneau proposé : {formatDate(appointment.proposed_date)} à{" "}
                        {appointment.proposed_start_time}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {appointment.service_name || "Consultation"} · {appointment.client_phone} ·{" "}
                      {appointment.client_email}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:shrink-0">
                    {appointment.status === "reschedule_proposed" ? (
                      <p className="self-center text-sm text-muted-foreground">
                        En attente de la réponse du patient.
                      </p>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-outline flex-1 text-primary sm:flex-none"
                          onClick={() => openRefuse(appointment)}
                          disabled={savingId === String(appointment.id)}
                        >
                          <X className="h-4 w-4" /> Refuser
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline flex-1 sm:flex-none"
                          onClick={() => openReschedule(appointment)}
                          disabled={savingId === String(appointment.id)}
                        >
                          <Clock3 className="h-4 w-4" /> Reporter
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary flex-1 sm:flex-none"
                          onClick={() => respondToAppointment(appointment, "confirmed")}
                          disabled={savingId === String(appointment.id)}
                        >
                          <Check className="h-4 w-4" /> Accepter
                        </button>
                      </>
                    )}
                    {canRemoveAppointment(appointment.status) && (
                      <button
                        type="button"
                        className="btn btn-outline flex-1 sm:flex-none"
                        aria-label="Supprimer le rendez-vous"
                        onClick={() => removeAppointment(appointment)}
                        disabled={savingId === String(appointment.id)}
                      >
                        <Trash2 className="h-4 w-4" /> Supprimer
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-6 py-12 text-center">
              <Inbox className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
              <p className="font-medium">Aucune demande en attente</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Les prochaines demandes de patients apparaîtront ici.
              </p>
            </div>
          )}
        </section>

        {confirmed.length > 0 && (
          <section className="mt-5 overflow-hidden rounded-xl border bg-card shadow-soft">
            <div className="border-b px-5 py-4 sm:px-6">
              <h2 className="font-display text-lg font-bold">Rendez-vous confirmés</h2>
            </div>
            <ul className="divide-y">
              {confirmed.map((appointment) => (
                <li
                  key={appointment.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6"
                >
                  <div className="flex items-center gap-3">
                    <CalendarDays className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="font-semibold">{appointment.client_name}</p>
                      <p className="text-sm capitalize text-muted-foreground">
                        {formatDate(appointment.date)} à {appointment.start_time}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={appointment.status} date={appointment.date} />
                    <button
                      type="button"
                      className="btn btn-outline h-8 px-2 text-xs"
                      aria-label="Supprimer le rendez-vous"
                      onClick={() => removeAppointment(appointment)}
                      disabled={savingId === String(appointment.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Supprimer
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {cancelled.length > 0 && (
          <section className="mt-5 overflow-hidden rounded-xl border bg-card shadow-soft">
            <div className="border-b px-5 py-4 sm:px-6">
              <h2 className="font-display text-lg font-bold">Rendez-vous annulés</h2>
            </div>
            <ul className="divide-y">
              {cancelled.map((appointment) => (
                <li
                  key={appointment.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6"
                >
                  <div>
                    <p className="font-semibold">{appointment.client_name}</p>
                    <p className="text-sm capitalize text-muted-foreground">
                      {formatDate(appointment.date)} à {appointment.start_time}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={appointment.status} date={appointment.date} />
                    <button
                      type="button"
                      className="btn btn-outline h-8 px-2 text-xs"
                      aria-label="Supprimer le rendez-vous"
                      onClick={() => removeAppointment(appointment)}
                      disabled={savingId === String(appointment.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Supprimer
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      <Modal
        open={Boolean(reschedulingAppointment)}
        onClose={() => setReschedulingAppointment(null)}
        title="Proposer un nouveau créneau"
        footer={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setReschedulingAppointment(null)}
            >
              Annuler
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={proposeNewAppointmentTime}
              disabled={
                !proposedDate ||
                !proposedTime ||
                savingId === String(reschedulingAppointment?.id ?? "")
              }
            >
              Envoyer la proposition
            </button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          Choisissez une autre date et une heure pour {reschedulingAppointment?.client_name}.
        </p>
        <Field label="Message pour le patient" id="reschedule-message">
          <textarea
            id="reschedule-message"
            className="field min-h-24 resize-y"
            maxLength={500}
            value={doctorMessage}
            onChange={(event) => setDoctorMessage(event.target.value)}
            placeholder="Écrivez librement la raison du report…"
          />
          <span className="text-xs text-muted-foreground">
            Facultatif. Ce texte sera montré au patient, sans motif prédéfini.
          </span>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nouvelle date" id="proposed-date">
            <input
              id="proposed-date"
              className="field"
              type="date"
              min={localDateString()}
              value={proposedDate}
              onChange={(event) => setProposedDate(event.target.value)}
              required
            />
          </Field>
          <Field label="Nouvelle heure" id="proposed-time">
            <input
              id="proposed-time"
              className="field"
              type="time"
              value={proposedTime}
              onChange={(event) => setProposedTime(event.target.value)}
              required
            />
          </Field>
        </div>
      </Modal>
      <Modal
        open={Boolean(refusingAppointment)}
        onClose={() => setRefusingAppointment(null)}
        title="Refuser le rendez-vous"
        footer={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setRefusingAppointment(null)}
            >
              Annuler
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={refuseAppointment}
              disabled={savingId === String(refusingAppointment?.id ?? "")}
            >
              Refuser la demande
            </button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          {refusingAppointment
            ? `${refusingAppointment.client_name}, ${formatDate(refusingAppointment.date)} à ${refusingAppointment.start_time}.`
            : ""}
        </p>
        <Field label="Message pour le patient" id="refuse-message">
          <textarea
            id="refuse-message"
            className="field min-h-24 resize-y"
            maxLength={500}
            value={doctorMessage}
            onChange={(event) => setDoctorMessage(event.target.value)}
            placeholder="Écrivez librement la raison du refus…"
          />
          <span className="text-xs text-muted-foreground">
            Facultatif. Ce texte sera montré au patient, sans motif prédéfini.
          </span>
        </Field>
      </Modal>
      <ProfileSettingsModal
        role="professional"
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}

export function ProfessionalDashboard() {
  return (
    <ProtectedRoute role="professional">
      <ProfessionalHome />
    </ProtectedRoute>
  );
}
