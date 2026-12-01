import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import frLocale from "@fullcalendar/core/locales/fr";
import type { EventInput, EventSourceFuncArg } from "@fullcalendar/core";
import type { Appointment } from "@/types";
import type { BlockedTime } from "@/lib/professional-dashboard-store";

const TUNISIAN_HOLIDAYS: Array<[string, string]> = [
  ["01-01", "Nouvel An"],
  ["01-14", "Journée de la Révolution et de la Jeunesse"],
  ["03-20", "Fête de l’Indépendance"],
  ["04-09", "Journée des Martyrs"],
  ["05-01", "Fête du Travail"],
  ["07-25", "Fête de la République"],
  ["08-13", "Fête de la Femme"],
  ["10-15", "Fête de l’Évacuation"],
  ["12-17", "Fête de la Révolution"],
];

function appointmentEnd(appointment: Appointment) {
  if (appointment.end_time && appointment.end_time !== appointment.start_time) {
    return `${appointment.date}T${appointment.end_time}`;
  }
  const [hours, minutes] = appointment.start_time.split(":").map(Number);
  const end = new Date(2000, 0, 1, hours, minutes + 30);
  return `${appointment.date}T${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`;
}

function nextDay(date: string) {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + 1);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function holidayEvents(info: EventSourceFuncArg): EventInput[] {
  const events: EventInput[] = [];
  for (let year = info.start.getFullYear(); year <= info.end.getFullYear(); year += 1) {
    TUNISIAN_HOLIDAYS.forEach(([monthDay, title]) => {
      const date = `${year}-${monthDay}`;
      events.push({
        id: `holiday-${date}`,
        title,
        start: date,
        allDay: true,
        classNames: ["pro-calendar__holiday"],
        extendedProps: { kind: "holiday" },
      });
    });
  }
  return events;
}

export default function AppointmentCalendar({
  appointments,
  blockedTimes,
  weeklyDaysOff,
  onSelectAppointment,
  onSelectDate,
}: {
  appointments: Appointment[];
  blockedTimes: BlockedTime[];
  weeklyDaysOff: number[];
  onSelectAppointment: (appointment: Appointment) => void;
  onSelectDate: (date: string) => void;
}) {
  const daysOff: EventInput[] = weeklyDaysOff.map((day) => ({
    id: `weekly-off-${day}`,
    title: "Jour non travaillé",
    daysOfWeek: [day],
    display: "background",
    classNames: ["pro-calendar__weekly-off"],
    extendedProps: { kind: "weekly-off" },
  }));
  const blocks: EventInput[] = blockedTimes.map((block) => ({
    id: block.id,
    title: block.label || "Indisponible",
    start: block.startTime ? `${block.date}T${block.startTime}` : block.date,
    end: block.endTime ? `${block.date}T${block.endTime}` : nextDay(block.date),
    allDay: !block.startTime,
    display: block.startTime ? "auto" : "background",
    classNames: ["pro-calendar__blocked"],
    extendedProps: { kind: "blocked" },
  }));
  const appointmentsToShow: EventInput[] = appointments
    .filter((appointment) => appointment.status === "pending" || appointment.status === "confirmed")
    .map((appointment) => ({
      id: `appointment-${appointment.id}`,
      title: `${appointment.status === "pending" ? "À confirmer · " : ""}${appointment.client_name}`,
      start: `${appointment.date}T${appointment.start_time}`,
      end: appointmentEnd(appointment),
      classNames: [
        appointment.status === "pending" ? "pro-calendar__pending" : "pro-calendar__confirmed",
      ],
      extendedProps: { appointment },
    }));
  const initialView =
    typeof window !== "undefined" && window.innerWidth <= 640 ? "timeGridDay" : "timeGridWeek";

  return (
    <div className="pro-calendar">
      <FullCalendar
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
        locale={frLocale}
        firstDay={1}
        initialView={initialView}
        headerToolbar={{
          left: "prev,next today",
          center: "title",
          right: "dayGridMonth,timeGridWeek,timeGridDay",
        }}
        buttonText={{ today: "Aujourd’hui", month: "Mois", week: "Semaine", day: "Jour" }}
        slotMinTime="07:00:00"
        slotMaxTime="21:00:00"
        allDaySlot
        height="auto"
        nowIndicator
        selectable
        events={async (info: EventSourceFuncArg) => [
          ...appointmentsToShow,
          ...blocks,
          ...daysOff,
          ...holidayEvents(info),
        ]}
        dateClick={(info) => onSelectDate(info.dateStr.slice(0, 10))}
        eventClick={(info) => {
          const appointment = info.event.extendedProps.appointment as Appointment | undefined;
          if (appointment) onSelectAppointment(appointment);
        }}
      />
    </div>
  );
}
