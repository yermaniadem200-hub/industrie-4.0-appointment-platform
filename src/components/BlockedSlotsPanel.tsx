import { useState, type FormEvent } from "react";
import { Ban, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Field, formatDate } from "@/components/common";
import { api } from "@/lib/api";

function todayInputValue() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function BlockedSlotsPanel() {
  const queryClient = useQueryClient();
  const blocks = useQuery({ queryKey: ["blocked-slots"], queryFn: () => api.blockedSlots.list() });
  const [allDay, setAllDay] = useState(false);
  const [date, setDate] = useState(todayInputValue);
  const [startTime, setStartTime] = useState("11:00");
  const [endTime, setEndTime] = useState("13:00");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<number | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!allDay && endTime <= startTime) {
      toast.error("L'heure de fin doit être après l'heure de début.");
      return;
    }
    setSaving(true);
    try {
      await api.blockedSlots.create({
        date,
        all_day: allDay,
        start_time: allDay ? undefined : startTime,
        end_time: allDay ? undefined : endTime,
        reason: reason.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ["blocked-slots"] });
      setReason("");
      toast.success(allDay ? "Journée bloquée." : "Plage horaire bloquée.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible de bloquer ce créneau.");
    } finally {
      setSaving(false);
    }
  }

  async function unblock(id: number) {
    setRemovingId(id);
    try {
      await api.blockedSlots.remove(id);
      await queryClient.invalidateQueries({ queryKey: ["blocked-slots"] });
      toast.success("Créneau débloqué.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible de débloquer ce créneau.");
    } finally {
      setRemovingId(null);
    }
  }

  const rows = blocks.data ?? [];

  return (
    <section
      className="overflow-hidden rounded-xl border bg-card shadow-soft"
      data-section="blocked-slots"
    >
      <div className="border-b px-5 py-4 sm:px-6">
        <h2 className="font-display text-xl font-bold">Indisponibilités</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Bloquez une journée entière ou une plage horaire. Ces créneaux ne sont plus proposés aux
          patients.
        </p>
      </div>

      <form onSubmit={submit} className="grid gap-4 border-b px-5 py-4 sm:px-6">
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="mb-1 text-sm font-semibold">Type de blocage</legend>
          <label
            className={`cursor-pointer rounded-md border px-3 py-2 text-sm font-semibold ${allDay ? "border-primary bg-accent" : "bg-background"}`}
          >
            <input
              type="radio"
              name="block-kind"
              className="sr-only"
              checked={allDay}
              onChange={() => setAllDay(true)}
            />
            Journée entière
          </label>
          <label
            className={`cursor-pointer rounded-md border px-3 py-2 text-sm font-semibold ${!allDay ? "border-primary bg-accent" : "bg-background"}`}
          >
            <input
              type="radio"
              name="block-kind"
              className="sr-only"
              checked={!allDay}
              onChange={() => setAllDay(false)}
            />
            Plage horaire
          </label>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Date" id="block-date">
            <input
              id="block-date"
              className="field"
              type="date"
              min={todayInputValue()}
              value={date}
              onChange={(event) => setDate(event.target.value)}
              required
            />
          </Field>
          {!allDay && (
            <>
              <Field label="De" id="block-start">
                <input
                  id="block-start"
                  className="field"
                  type="time"
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                  required
                />
              </Field>
              <Field label="À" id="block-end">
                <input
                  id="block-end"
                  className="field"
                  type="time"
                  value={endTime}
                  onChange={(event) => setEndTime(event.target.value)}
                  required
                />
              </Field>
            </>
          )}
        </div>

        <Field label="Motif (optionnel)" id="block-reason">
          <input
            id="block-reason"
            className="field"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={200}
            placeholder="Congé, pause, formation…"
          />
        </Field>

        <div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Ban className="h-4 w-4" /> {saving ? "Blocage…" : "Bloquer"}
          </button>
        </div>
      </form>

      {blocks.isLoading ? (
        <p className="p-6 text-sm text-muted-foreground">Chargement des indisponibilités…</p>
      ) : rows.length ? (
        <ul className="divide-y">
          {rows.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6"
              data-blocked-id={item.id}
            >
              <div>
                <p className="font-semibold capitalize">
                  {formatDate(item.date)}
                  {item.all_day
                    ? " · Journée entière"
                    : ` · ${item.start_label} – ${item.end_label}`}
                </p>
                {item.reason && (
                  <p className="mt-0.5 text-sm text-muted-foreground">{item.reason}</p>
                )}
              </div>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => unblock(item.id)}
                disabled={removingId === item.id}
              >
                <Trash2 className="h-4 w-4" /> Débloquer
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-6 py-8 text-sm text-muted-foreground">
          Aucune indisponibilité enregistrée.
        </p>
      )}
    </section>
  );
}
