export type Role = "client" | "professional";

export interface Me {
  id: number | string;
  role: Role;
  email: string;
  profile_completed: boolean;
  name: string | null;
  phone?: string;
  sms_notifications?: boolean;
  email_notifications?: boolean;
  specialty?: string;
  clinic_address?: string;
  clinic_phone?: string;
  fee_dt?: number;
  license_id?: string;
  verification_status?: "unverified" | "pending" | "verified" | "rejected";
}

export interface Profile {
  name: string;
  phone: string;
  city?: string;
  address?: string;
  job?: string;
  photo_url?: string;
  specialty?: string;
  bio?: string;
}

export interface Service {
  id: number;
  name: string;
  duration_min: number;
  price_dt?: number;
  active: boolean;
}

export interface Period {
  start_time: string;
  end_time: string;
}

export interface DayAvailability {
  day_of_week: number;
  enabled: boolean;
  periods: Period[];
}

export interface Break {
  id: number;
  label: string;
  start_time: string;
  end_time: string;
  days: number[];
}

export interface AvailabilitySettings {
  days: DayAvailability[];
  slot_duration: number;
  breaks: Break[];
}

export interface AvailabilityResponse {
  professional_id: string;
  days: DayAvailability[];
  slot_duration: number;
}

export interface DoctorUnavailability {
  closed_dates: string[];
  unavailable_hours: Record<string, string[]>;
}

export interface TimeOff {
  id: number;
  start_date: string;
  end_date: string;
  start_time?: string;
  end_time?: string;
  reason?: string;
}

export interface BlockedSlot {
  id: number;
  date: string;
  start_time: string;
  end_time: string;
  start_label: string;
  end_label: string | null;
  all_day: boolean;
  reason?: string | null;
}

export interface BlockedSlotInput {
  date: string;
  all_day: boolean;
  start_time?: string;
  end_time?: string;
  reason?: string;
}

export interface Holiday {
  id: number;
  label: string;
  date: string;
  enabled: boolean;
  is_fixed: boolean;
}

export interface BookingRules {
  min_notice_hours: number;
  max_advance_days: number;
  buffer_minutes: number;
  confirmation_mode: "auto" | "manual";
  reminder_hours: number | null;
}

export type AppointmentStatus =
  | "pending"
  | "confirmed"
  | "rejected"
  | "reschedule_proposed"
  | "cancelled"
  | "done"
  | "completed"
  | "archived"
  | "no_show";

export interface Appointment {
  id: string | number;
  professional_id: string | number;
  client_id: string | number | null;
  client_name: string;
  client_phone: string;
  client_email: string;
  service_id: number | null;
  service_name: string | null;
  date: string;
  start_time: string;
  end_time: string;
  status: AppointmentStatus;
  proposed_date?: string;
  proposed_start_time?: string;
  professional_name?: string;
  specialist_message?: string | null;
}

export interface ClientRow {
  id: number;
  name: string;
  email: string;
  phone: string;
  photo_url?: string;
  appointments_count: number;
  no_show_count: number;
  last_visit?: string;
  note?: string;
}

export interface Notification {
  id: number;
  type: string;
  text: string;
  created_at: string;
  read: boolean;
}

export interface Professional extends Profile {
  id: string | number;
  user_id?: string | number;
  full_name?: string;
  clinic_address?: string;
  fee_dt?: number;
  services: Service[];
  availability?: DayAvailability[];
}

export interface ClientDashboard {
  next_appointment: Appointment | null;
  profile_completion: number;
  missing_fields: string[];
}

export interface ProDashboard {
  today: Appointment[];
  week_count: number;
  cancelled_week: number;
  next: Appointment | null;
  pending: Appointment[];
}

export interface ChatRequest {
  conversation_id?: string;
  professional_id: string;
  message: string;
}

export interface ChatSuggestion {
  label: string;
  value: string;
}

export interface ChatResponse {
  conversation_id: string;
  reply: string;
  intent: string;
  suggestions?: ChatSuggestion[];
  appointment?: Appointment;
}

export interface ChatHistoryMessage {
  role: "user" | "bot";
  text: string;
  created_at: string;
}

export interface NewAppointmentInput {
  professional_id: string;
  client_name: string;
  date: string;
  start_time: string;
  client_phone: string;
  client_email: string;
  service_id?: number | null;
}
