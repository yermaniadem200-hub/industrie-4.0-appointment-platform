import type { Appointment, AppointmentStatus, Service } from "@/types";

export type ProAvailabilityStatus = "available" | "busy";

export interface BlockedTime {
  id: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  label: string;
}

export interface ProfessionalDashboardState {
  appointments: Appointment[];
  services: Service[];
  availabilityStatus: ProAvailabilityStatus;
  weeklyDaysOff: number[];
  blockedTimes: BlockedTime[];
}

const DASHBOARD_STATE_PREFIX = "rdv.professional-dashboard.v1";
const memoryState = new Map<string, ProfessionalDashboardState>();
let nextId = 1;

function isoDateFromOffset(offset: number) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function makeAppointment(
  id: number,
  clientId: number,
  clientName: string,
  phone: string,
  email: string,
  dateOffset: number,
  startTime: string,
  serviceName: string,
  status: AppointmentStatus,
): Appointment {
  const [hours, minutes] = startTime.split(":").map(Number);
  const end = new Date(2000, 0, 1, hours, minutes + 30);
  return {
    id,
    professional_id: "local-professional",
    client_id: clientId,
    client_name: clientName,
    client_phone: phone,
    client_email: email,
    service_id: 1,
    service_name: serviceName,
    date: isoDateFromOffset(dateOffset),
    start_time: startTime,
    end_time: `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`,
    status,
  };
}

function defaultState(): ProfessionalDashboardState {
  return {
    appointments: [
      makeAppointment(
        1,
        1,
        "Amira Ben Salem",
        "22111222",
        "amira@example.tn",
        0,
        "09:00",
        "Consultation",
        "confirmed",
      ),
      makeAppointment(
        2,
        2,
        "Yassine Trabelsi",
        "98123456",
        "yassine@example.tn",
        0,
        "11:00",
        "Consultation",
        "pending",
      ),
      makeAppointment(
        3,
        3,
        "Nour Jlassi",
        "55443322",
        "nour@example.tn",
        1,
        "10:30",
        "Suivi",
        "confirmed",
      ),
      makeAppointment(
        4,
        1,
        "Amira Ben Salem",
        "22111222",
        "amira@example.tn",
        4,
        "14:00",
        "Consultation",
        "pending",
      ),
      makeAppointment(
        5,
        4,
        "Sana Gharbi",
        "20987654",
        "sana@example.tn",
        -12,
        "08:30",
        "Suivi",
        "done",
      ),
    ],
    services: [
      { id: 1, name: "Consultation", duration_min: 30, price_dt: 50, active: true },
      { id: 2, name: "Consultation de suivi", duration_min: 30, price_dt: 35, active: true },
      { id: 3, name: "Téléconsultation", duration_min: 25, price_dt: 40, active: true },
    ],
    availabilityStatus: "available",
    weeklyDaysOff: [0, 6],
    blockedTimes: [],
  };
}

function storageKey(userId: string) {
  return `${DASHBOARD_STATE_PREFIX}.${encodeURIComponent(userId)}`;
}

export function readProfessionalDashboard(userId: string): ProfessionalDashboardState {
  const key = storageKey(userId);
  const cached = memoryState.get(key);
  if (cached) return cached;

  const initial = defaultState();
  memoryState.set(key, initial);
  return initial;
}

export function writeProfessionalDashboard(userId: string, state: ProfessionalDashboardState) {
  memoryState.set(storageKey(userId), state);
  return true;
}

const TUNISIAN_HOLIDAY_DAYS = new Set([
  "01-01",
  "01-14",
  "03-20",
  "04-09",
  "05-01",
  "07-25",
  "08-13",
  "10-15",
  "12-17",
]);

export function professionalBookingBlockReason(
  professionalId: string,
  date: string,
  startTime: string,
  durationMinutes = 30,
): string | null {
  if (TUNISIAN_HOLIDAY_DAYS.has(date.slice(5))) return "Ce jour est férié en Tunisie.";

  const saved = memoryState.get(storageKey(professionalId));
  if (!saved) return null;
  if (saved.availabilityStatus === "busy") return "Ce professionnel est actuellement occupé.";

  const weekday = new Date(`${date}T12:00:00`).getDay();
  if (saved.weeklyDaysOff.includes(weekday)) return "Ce professionnel ne reçoit pas ce jour-là.";

  const [hours, minutes] = startTime.split(":").map(Number);
  const requestedStart = hours * 60 + minutes;
  const requestedEnd = requestedStart + durationMinutes;
  const overlapsBlockedTime = saved.blockedTimes.some((block) => {
    if (block.date !== date) return false;
    if (!block.startTime || !block.endTime) return true;
    const [blockedStartHour, blockedStartMinute] = block.startTime.split(":").map(Number);
    const [blockedEndHour, blockedEndMinute] = block.endTime.split(":").map(Number);
    const blockedStart = blockedStartHour * 60 + blockedStartMinute;
    const blockedEnd = blockedEndHour * 60 + blockedEndMinute;
    return requestedStart < blockedEnd && requestedEnd > blockedStart;
  });

  return overlapsBlockedTime ? "Ce créneau est indisponible." : null;
}

export function createBlockedTime(input: Omit<BlockedTime, "id">): BlockedTime {
  nextId += 1;
  return { ...input, id: `blocked-${Date.now()}-${nextId}` };
}

export function setAppointmentStatus(
  appointments: Appointment[],
  appointmentId: number,
  status: "confirmed" | "cancelled",
) {
  let changed = false;
  const next = appointments.map((appointment) => {
    if (appointment.id !== appointmentId || appointment.status !== "pending") return appointment;
    changed = true;
    return { ...appointment, status };
  });
  return changed ? next : appointments;
}

export function setAppointmentProposal(
  appointments: Appointment[],
  appointmentId: number,
  proposedDate: string,
  proposedStartTime: string,
) {
  let changed = false;
  const next = appointments.map((appointment) => {
    if (appointment.id !== appointmentId || appointment.status !== "pending") return appointment;
    changed = true;
    return {
      ...appointment,
      proposed_date: proposedDate,
      proposed_start_time: proposedStartTime,
    };
  });
  return changed ? next : appointments;
}

export function clearProfessionalDashboardMemory() {
  memoryState.clear();
}
