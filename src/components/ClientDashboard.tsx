import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CalendarDays, Clock3, MapPin, Stethoscope, Trash2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppointmentTicket } from "@/components/AppointmentTicket";
import { BookingCalendar } from "@/components/BookingCalendar";
import { ChatWindow } from "@/components/ChatWindow";
import { DashboardHeader, useAppointmentsRealtime } from "@/components/NotificationBell";
import { ProfileSettingsModal } from "@/components/ProfileSettingsModal";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { StatusBadge, canRemoveAppointment, formatDate } from "@/components/common";
import { api } from "@/lib/api";
import { notifyBookingSent, useAppointmentStatusToasts } from "@/lib/booking-toasts";
import { displayError } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import type { Professional } from "@/types";

function professionalKey(item: Professional) {
  return String(item.user_id ?? item.id);
}

const HOURLY_SLOTS = Array.from(
  { length: 9 },
  (_, index) => `${String(8 + index).padStart(2, "0")}:00`,
);

function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function addDays(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return localDateString(date);
}

function isHourlySlot(value: string) {
  return HOURLY_SLOTS.includes(value);
}

function ClientHome() {
  const { me } = useAuth();
  const userId = String(me?.id ?? "");
  const queryClient = useQueryClient();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [professionalId, setProfessionalId] = useState("");
  const [query, setQuery] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [clientName, setClientName] = useState(me?.name ?? "");
  const [clientPhone, setClientPhone] = useState(me?.phone ?? "");

  const appointmentsKey = ["appointments", userId] as const;
  const appointments = useQuery({
    queryKey: appointmentsKey,
    queryFn: () => api.appointments.list(),
    enabled: Boolean(userId),
    refetchInterval: 10_000,
  });
  useAppointmentStatusToasts(appointments.data);
  const professionals = useQuery({
    queryKey: ["professionals"],
    queryFn: () => api.professionals.list(),
  });
  const profile = useQuery({
    queryKey: ["profile", userId],
    queryFn: () => api.profile.get(),
    enabled: Boolean(userId),
  });
  useAppointmentsRealtime("client");

  useEffect(() => {
    if (!profile.data) return;
    setClientName(profile.data.full_name || profile.data.name || "");
    setClientPhone(profile.data.phone || "");
  }, [profile.data]);

  const sortedProfessionals = useMemo(() => {
    const rows = [...(professionals.data ?? [])];
    rows.sort((left, right) => {
      const featured = (name?: string) => (/mohamed ben attia/i.test(name ?? "") ? 0 : 1);
      return featured(left.full_name ?? left.name) - featured(right.full_name ?? right.name);
    });
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((item) =>
      `${item.full_name ?? item.name} ${item.specialty} ${item.clinic_address ?? item.address ?? ""}`
        .toLowerCase()
        .includes(needle),
    );
  }, [professionals.data, query]);

  useEffect(() => {
    if (professionalId || !sortedProfessionals.length) return;
    setProfessionalId(professionalKey(sortedProfessionals[0]));
  }, [professionalId, sortedProfessionals]);

  const provider = professionals.data?.find(
    (item) => professionalKey(item) === professionalId || String(item.id) === professionalId,
  );
  const selectedDoctorName = provider ? `Dr. ${provider.full_name || provider.name}` : undefined;
  const today = localDateString();
  const horizon = addDays(today, 70);
  const schedule = useQuery({
    queryKey: ["unavailability", provider?.id, today, horizon],
    queryFn: () => api.professionals.unavailability(String(provider?.id), today, horizon),
    enabled: Boolean(provider?.id),
  });
  const closedDates = useMemo(() => new Set(schedule.data?.closed_dates ?? []), [schedule.data]);
  const availableHours = useMemo(() => {
    if (!date || !schedule.data || closedDates.has(date)) return [];
    const taken = new Set(schedule.data.unavailable_hours[date] ?? []);
    const now = new Date();
    return HOURLY_SLOTS.filter((slot) => !taken.has(slot) && new Date(`${date}T${slot}:00`) > now);
  }, [date, schedule.data, closedDates]);

  useEffect(() => {
    if (date && closedDates.has(date)) setDate("");
  }, [date, closedDates]);

  useEffect(() => {
    if (time && date && schedule.data && !availableHours.includes(time)) setTime("");
  }, [time, date, schedule.data, availableHours]);

  const book = useMutation({
    mutationFn: () => {
      if (!provider) throw new Error("Choisissez un professionnel.");
      if (!date || !availableHours.includes(time) || !isHourlySlot(time)) {
        throw new Error("Ce créneau n'est pas disponible");
      }
      return api.appointments.create({
        professional_id: String(provider.id),
        client_name: clientName,
        client_phone: clientPhone,
        client_email: me?.email ?? "",
        date,
        start_time: time,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: appointmentsKey });
      await queryClient.invalidateQueries({ queryKey: ["unavailability"] });
      notifyBookingSent();
      setDate("");
      setTime("");
    },
    onError: (error) => toast.error(displayError(error)),
  });
  const respondToReschedule = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) =>
      accept ? api.appointments.acceptReschedule(id) : api.appointments.declineReschedule(id),
    onSuccess: async (_appointment, variables) => {
      await queryClient.invalidateQueries({ queryKey: appointmentsKey });
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
      toast.success(
        variables.accept
          ? "Report accepté. Le rendez-vous est confirmé."
          : "Report refusé. Le rendez-vous est annulé.",
      );
    },
    onError: (error) => toast.error(displayError(error)),
  });
  const removeAppointment = useMutation({
    mutationFn: (id: string) => api.appointments.archive(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: appointmentsKey });
      toast.success("Rendez-vous supprimé.");
    },
    onError: (error) => toast.error(displayError(error)),
  });

  return (
    <>
      <DashboardHeader role="client" onSettings={() => setSettingsOpen(true)} />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-6">
        <header>
          <p className="mb-1 text-sm font-semibold uppercase tracking-[0.16em] text-primary">
            Espace patient
          </p>
          <h1 className="font-display text-3xl font-bold sm:text-4xl">
            Bonjour{me?.name ? `, ${me.name.split(" ")[0]}` : ""}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Réservez une consultation ou préparez votre prochaine discussion avec l&apos;assistant.
          </p>
        </header>

        <section className="grid items-start gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          <section id="booking-form" className="card-surface p-5 sm:p-6">
            <div className="mb-5">
              <h2 className="font-display text-2xl font-bold">Prendre rendez-vous</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Choisissez un praticien, une date et un horaire. Test Professional (Dentiste) est
                mis en avant dans la liste.
              </p>
            </div>

            <label className="mb-4 block">
              <span className="mb-1 block text-sm font-semibold">Rechercher un praticien</span>
              <input
                className="field"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Nom, spécialité, ville…"
              />
            </label>

            {professionals.isLoading ? (
              <p className="text-sm text-muted-foreground">Chargement des professionnels…</p>
            ) : sortedProfessionals.length ? (
              <div className="mb-5 grid gap-3">
                {sortedProfessionals.map((item) => {
                  const id = professionalKey(item);
                  const selected = professionalId === id;
                  return (
                    <button
                      type="button"
                      key={id}
                      onClick={() => setProfessionalId(id)}
                      className={`flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left transition ${
                        selected ? "border-primary bg-accent" : "bg-background hover:bg-secondary"
                      }`}
                    >
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <Stethoscope className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">Dr. {item.full_name ?? item.name}</span>
                        </span>
                        <span className="mt-0.5 block text-sm text-muted-foreground">
                          {item.specialty}
                        </span>
                        {(item.clinic_address || item.address) && (
                          <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                            <MapPin className="h-3 w-3" />
                            {item.clinic_address || item.address}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg bg-secondary p-4 text-sm text-muted-foreground">
                Aucun professionnel n&apos;est encore disponible.
              </div>
            )}

            <form
              className="space-y-4"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                book.mutate();
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-sm font-semibold">Date</p>
                  {schedule.isError ? (
                    <p className="text-sm text-primary" role="alert">
                      Impossible de vérifier les disponibilités.
                    </p>
                  ) : (
                    <BookingCalendar
                      value={date}
                      min={today}
                      max={horizon}
                      closedDates={closedDates}
                      pending={schedule.isLoading}
                      onChange={(next) => {
                        setDate(next);
                        setTime("");
                      }}
                    />
                  )}
                </div>
                <div>
                  <label htmlFor="booking-time" className="mb-1 block text-sm font-semibold">
                    Heure
                  </label>
                  <select
                    id="booking-time"
                    className="field"
                    value={time}
                    onChange={(event) => setTime(event.target.value)}
                    required
                    disabled={!date || schedule.isLoading || schedule.isError}
                  >
                    <option value="">
                      {date ? "Choisir un créneau" : "Choisissez d'abord une date"}
                    </option>
                    {availableHours.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                  {date && schedule.data && availableHours.length === 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Aucun créneau libre ce jour-là.
                    </p>
                  )}
                </div>
              </div>
              <p className="rounded-lg bg-secondary p-3 text-xs leading-relaxed text-muted-foreground">
                Réservation au nom de{" "}
                <strong className="text-foreground">{clientName || "votre profil"}</strong>.
              </p>
              <button className="btn btn-primary w-full" disabled={book.isPending || !provider}>
                {book.isPending ? "Envoi de la demande…" : "Envoyer la demande"}
              </button>
            </form>

            {appointments.data?.filter((item) => item.status !== "archived").length ? (
              <ul className="mt-6 divide-y border-t pt-4">
                {appointments.data
                  .filter((item) => item.status !== "archived")
                  .sort(
                    (left, right) =>
                      Number(right.status === "reschedule_proposed") -
                      Number(left.status === "reschedule_proposed"),
                  )
                  .slice(0, 5)
                  .map((item) => (
                    <li
                      key={item.id}
                      className={
                        item.status === "confirmed"
                          ? "py-3"
                          : "flex flex-wrap items-center justify-between gap-3 py-3"
                      }
                    >
                      {item.status === "confirmed" ? (
                        <AppointmentTicket
                          appointment={item}
                          actions={
                            canRemoveAppointment(item.status) ? (
                              <button
                                type="button"
                                className="btn btn-outline h-9 px-3 text-xs"
                                aria-label="Supprimer le rendez-vous"
                                disabled={removeAppointment.isPending}
                                onClick={() => removeAppointment.mutate(String(item.id))}
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Supprimer
                              </button>
                            ) : undefined
                          }
                        />
                      ) : (
                        <>
                          <div>
                            <p className="font-semibold">Dr. {item.professional_name}</p>
                            <p className="mt-0.5 flex items-center gap-1.5 text-sm capitalize text-muted-foreground">
                              <CalendarDays className="h-3.5 w-3.5" />
                              {formatDate(item.date)}
                              <Clock3 className="h-3.5 w-3.5" />
                              {item.start_time}
                            </p>
                            {item.status === "reschedule_proposed" &&
                              item.proposed_date &&
                              item.proposed_start_time && (
                                <p className="mt-1 text-sm font-medium text-primary">
                                  Nouveau créneau proposé : {formatDate(item.proposed_date)} à{" "}
                                  {item.proposed_start_time}
                                </p>
                              )}
                            {item.specialist_message && (
                              <p className="mt-1 max-w-md whitespace-pre-wrap text-sm text-foreground">
                                Message du médecin : {item.specialist_message}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge status={item.status} date={item.date} />
                            {item.status === "reschedule_proposed" && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-primary h-8 px-2 text-xs"
                                  disabled={respondToReschedule.isPending}
                                  onClick={() =>
                                    respondToReschedule.mutate({
                                      id: String(item.id),
                                      accept: true,
                                    })
                                  }
                                >
                                  Accepter le report
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline h-8 px-2 text-xs"
                                  disabled={respondToReschedule.isPending}
                                  onClick={() =>
                                    respondToReschedule.mutate({
                                      id: String(item.id),
                                      accept: false,
                                    })
                                  }
                                >
                                  Refuser
                                </button>
                              </>
                            )}
                            {canRemoveAppointment(item.status) && (
                              <button
                                type="button"
                                className="btn btn-outline h-8 px-2 text-xs"
                                aria-label="Supprimer le rendez-vous"
                                disabled={removeAppointment.isPending}
                                onClick={() => removeAppointment.mutate(String(item.id))}
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Supprimer
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </li>
                  ))}
              </ul>
            ) : null}
          </section>

          {professionalId ? (
            <ChatWindow
              key={professionalId}
              professionalId={professionalId}
              professionalName={selectedDoctorName}
              professionalSpecialty={provider?.specialty}
            />
          ) : (
            <section className="card-surface flex min-h-[28rem] items-center justify-center p-6 text-sm text-muted-foreground">
              Chargement de l&apos;assistant…
            </section>
          )}
        </section>
      </main>
      <ProfileSettingsModal
        role="client"
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}

export function ClientDashboard() {
  return (
    <ProtectedRoute role="client">
      <ClientHome />
    </ProtectedRoute>
  );
}
