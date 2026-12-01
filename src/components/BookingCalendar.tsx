import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const WEEKDAYS = ["L", "M", "M", "J", "V", "S", "D"];

function parseIso(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function toIso(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function BookingCalendar({
  value,
  min,
  max,
  closedDates,
  pending = false,
  onChange,
}: {
  value: string;
  min: string;
  max: string;
  closedDates: ReadonlySet<string>;
  pending?: boolean;
  onChange: (next: string) => void;
}) {
  const [cursor, setCursor] = useState(() => (value || min).slice(0, 7));
  const [year, month] = cursor.split("-").map(Number);
  const title = new Date(year, month - 1, 1).toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
  });
  const cells = useMemo(() => {
    const first = new Date(year, month - 1, 1);
    const lead = (first.getDay() + 6) % 7;
    const count = new Date(year, month, 0).getDate();
    return [
      ...Array.from({ length: lead }, () => null),
      ...Array.from({ length: count }, (_, index) => toIso(new Date(year, month - 1, index + 1))),
    ];
  }, [year, month]);
  const minMonth = min.slice(0, 7);
  const maxMonth = max.slice(0, 7);

  function shift(delta: number) {
    const next = new Date(year, month - 1 + delta, 1);
    setCursor(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`);
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          className="btn btn-outline h-8 px-2"
          onClick={() => shift(-1)}
          disabled={cursor <= minMonth}
          aria-label="Mois précédent"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <p className="text-sm font-semibold capitalize">{title}</p>
        <button
          type="button"
          className="btn btn-outline h-8 px-2"
          onClick={() => shift(1)}
          disabled={cursor >= maxMonth}
          aria-label="Mois suivant"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-muted-foreground">
        {WEEKDAYS.map((label, index) => (
          <span key={`${label}-${index}`}>{label}</span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1" role="grid" aria-label="Choisir une date">
        {cells.map((iso, index) => {
          if (!iso) return <span key={`empty-${index}`} />;
          const closed = closedDates.has(iso);
          const outside = iso < min || iso > max;
          const disabled = pending || closed || outside;
          const selected = iso === value;
          const spoken = parseIso(iso).toLocaleDateString("fr-FR", {
            weekday: "long",
            day: "numeric",
            month: "long",
          });
          return (
            <button
              key={iso}
              type="button"
              data-date={iso}
              data-closed={closed ? "true" : "false"}
              disabled={disabled}
              aria-pressed={selected}
              aria-label={closed ? `${spoken}, indisponible` : spoken}
              onClick={() => onChange(iso)}
              className={`h-9 rounded-md text-sm ${
                selected
                  ? "bg-primary font-semibold text-primary-foreground"
                  : closed
                    ? "cursor-not-allowed bg-secondary text-muted-foreground line-through opacity-50"
                    : disabled
                      ? "cursor-not-allowed text-muted-foreground/40"
                      : "hover:bg-accent"
              }`}
            >
              {parseIso(iso).getDate()}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Les jours barrés sont fermés.</p>
    </div>
  );
}
