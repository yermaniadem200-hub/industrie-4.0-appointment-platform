import type {
  Appointment,
  AppointmentStatus,
  AvailabilitySettings,
  BookingRules,
  ChatHistoryMessage,
  ChatResponse,
  ClientRow,
  Holiday,
  Me,
  NewAppointmentInput,
  Notification,
  Professional,
  Profile,
  Role,
  Service,
  TimeOff,
} from "@/types";

export class MockHttpError extends Error {
  status: number;
  data: unknown;
  constructor(status: number, data: { message?: string; errors?: Record<string, string> }) {
    super(data.message ?? "Erreur");
    this.status = status;
    this.data = data;
  }
}

const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return ymd(d);
};
const addMin = (t: string, m: number) => {
  const [h, mm] = t.split(":").map(Number);
  const tot = h * 60 + mm + m;
  return `${pad(Math.floor(tot / 60))}:${pad(tot % 60)}`;
};
const today = () => ymd(new Date());

interface Account {
  id: number;
  role: Role;
  email: string;
  password: string;
  profile: Profile | null;
}
const accounts: Account[] = [
  {
    id: 1,
    role: "client",
    email: "client@demo.tn",
    password: "Demo1234",
    profile: { name: "Adem Yermani", phone: "22111222", city: "Tunis" },
  },
  { id: 1, role: "professional", email: "pro@demo.tn", password: "Demo1234", profile: null },
];
const initialAccounts = structuredClone(accounts);
let session: Account | null = null;
let nextId = 100;

const defaultDays = () =>
  Array.from({ length: 7 }, (_, i) => ({
    day_of_week: i,
    enabled: i < 5,
    periods:
      i < 4
        ? [
            { start_time: "08:00", end_time: "12:00" },
            { start_time: "14:00", end_time: "18:00" },
          ]
        : i === 4
          ? [{ start_time: "08:00", end_time: "13:00" }]
          : [],
  }));

const professionals: Professional[] = [
  {
    id: 1,
    name: "Dr Salma Ben Ali",
    specialty: "Dentiste",
    address: "12 avenue Habib Bourguiba",
    city: "Tunis",
    phone: "71234567",
    bio: "Chirurgienne-dentiste, soins conservateurs et esthétique du sourire.",
    services: [
      { id: 1, name: "Consultation", duration_min: 30, price_dt: 40, active: true },
      { id: 2, name: "Détartrage", duration_min: 45, price_dt: 60, active: true },
      { id: 3, name: "Blanchiment", duration_min: 60, price_dt: 250, active: true },
    ],
    availability: defaultDays(),
  },
  {
    id: 2,
    name: "Dr Karim Trabelsi",
    specialty: "Médecin généraliste",
    address: "5 rue de Marseille",
    city: "Sfax",
    phone: "74556677",
    bio: "Médecine générale, suivi des maladies chroniques et vaccinations.",
    services: [
      { id: 4, name: "Consultation générale", duration_min: 20, price_dt: 35, active: true },
      { id: 5, name: "Certificat médical", duration_min: 15, price_dt: 20, active: true },
    ],
    availability: defaultDays(),
  },
  {
    id: 3,
    name: "Mme Ines Gharbi",
    specialty: "Kinésithérapeute",
    address: "23 boulevard 14 Janvier",
    city: "Sousse",
    phone: "73889900",
    bio: "Rééducation fonctionnelle et kinésithérapie du sport.",
    services: [
      { id: 6, name: "Séance de rééducation", duration_min: 45, price_dt: 45, active: true },
      { id: 7, name: "Massage thérapeutique", duration_min: 30, price_dt: 40, active: true },
    ],
    availability: defaultDays(),
  },
];
const pro1 = () => professionals[0];
const initialProfessionals = structuredClone(professionals);

const mk = (
  id: number,
  pid: number,
  cid: number,
  name: string,
  phone: string,
  email: string,
  sid: number,
  sname: string,
  day: number,
  start: string,
  dur: number,
  status: AppointmentStatus,
): Appointment => ({
  id,
  professional_id: pid,
  client_id: cid,
  client_name: name,
  client_phone: phone,
  client_email: email,
  service_id: sid,
  service_name: sname,
  date: addDays(day),
  start_time: start,
  end_time: addMin(start, dur),
  status,
});
let appointments: Appointment[] = [
  mk(
    1,
    1,
    1,
    "Adem Yermani",
    "22111222",
    "client@demo.tn",
    1,
    "Consultation",
    1,
    "10:00",
    30,
    "confirmed",
  ),
  mk(
    2,
    1,
    2,
    "Mariem Jlassi",
    "98123456",
    "mariem@exemple.tn",
    2,
    "Détartrage",
    0,
    "15:00",
    45,
    "confirmed",
  ),
  mk(
    3,
    2,
    1,
    "Adem Yermani",
    "22111222",
    "client@demo.tn",
    4,
    "Consultation générale",
    5,
    "09:30",
    20,
    "confirmed",
  ),
  mk(
    4,
    1,
    3,
    "Youssef Hammami",
    "55443322",
    "youssef@exemple.tn",
    1,
    "Consultation",
    -3,
    "11:00",
    30,
    "done",
  ),
  mk(
    5,
    3,
    1,
    "Adem Yermani",
    "22111222",
    "client@demo.tn",
    6,
    "Séance de rééducation",
    -7,
    "16:00",
    45,
    "done",
  ),
  mk(
    6,
    1,
    2,
    "Mariem Jlassi",
    "98123456",
    "mariem@exemple.tn",
    1,
    "Consultation",
    3,
    "09:00",
    30,
    "cancelled",
  ),
  mk(
    7,
    1,
    4,
    "Sana Bouzid",
    "20987654",
    "sana@exemple.tn",
    3,
    "Blanchiment",
    2,
    "14:00",
    60,
    "pending",
  ),
  mk(
    8,
    1,
    5,
    "Hedi Mansour",
    "50112233",
    "hedi@exemple.tn",
    1,
    "Consultation",
    -1,
    "08:30",
    30,
    "no_show",
  ),
];
const initialAppointments = structuredClone(appointments);

const clientNotes: Record<number, string> = { 1: "Préfère les rendez-vous le matin." };
let clientBase = [
  { id: 1, name: "Adem Yermani", email: "client@demo.tn", phone: "22111222" },
  { id: 2, name: "Mariem Jlassi", email: "mariem@exemple.tn", phone: "98123456" },
  { id: 3, name: "Youssef Hammami", email: "youssef@exemple.tn", phone: "55443322" },
  { id: 4, name: "Sana Bouzid", email: "sana@exemple.tn", phone: "20987654" },
  { id: 5, name: "Hedi Mansour", email: "hedi@exemple.tn", phone: "50112233" },
];

let availability: AvailabilitySettings = { days: defaultDays(), slot_duration: 30, breaks: [] };
let timeOff: TimeOff[] = [
  { id: 1, start_date: addDays(20), end_date: addDays(22), reason: "Congé" },
];
let rules: BookingRules = {
  min_notice_hours: 2,
  max_advance_days: 60,
  buffer_minutes: 0,
  confirmation_mode: "auto",
  reminder_hours: 24,
};

const FIXED_HOLIDAYS: [string, string][] = [
  ["01-01", "Nouvel An"],
  ["01-14", "Révolution et Jeunesse"],
  ["03-20", "Indépendance"],
  ["04-09", "Journée des Martyrs"],
  ["05-01", "Fête du Travail"],
  ["07-25", "Fête de la République"],
  ["08-13", "Fête de la Femme"],
  ["10-15", "Évacuation"],
  ["12-17", "Fête de la Révolution"],
];
let holidays: Holiday[] = [];
const holidaysFor = (year: number) => {
  if (!holidays.some((h) => h.date.startsWith(String(year)))) {
    holidays.push(
      ...FIXED_HOLIDAYS.map(([md, label]) => ({
        id: nextId++,
        label,
        date: `${year}-${md}`,
        enabled: true,
        is_fixed: true,
      })),
    );
  }
  return holidays
    .filter((h) => h.date.startsWith(String(year)))
    .sort((a, b) => a.date.localeCompare(b.date));
};

const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
let notifications: Notification[] = [
  {
    id: 1,
    type: "new_appointment",
    text: "Nouvelle demande de rendez-vous de Sana Bouzid.",
    created_at: ago(1),
    read: false,
  },
  {
    id: 2,
    type: "cancelled",
    text: "Mariem Jlassi a annulé son rendez-vous.",
    created_at: ago(5),
    read: false,
  },
  {
    id: 3,
    type: "reminder",
    text: "Rappel : 3 rendez-vous demain.",
    created_at: ago(20),
    read: false,
  },
  {
    id: 4,
    type: "no_show",
    text: "Hedi Mansour ne s'est pas présenté.",
    created_at: ago(30),
    read: true,
  },
  {
    id: 5,
    type: "system",
    text: "Bienvenue sur votre espace professionnel !",
    created_at: ago(200),
    read: true,
  },
];

interface Conv {
  proId: string | number;
  step: number;
  proposals: string[];
  messages: ChatHistoryMessage[];
}
const conversations = new Map<string, Conv>();

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const withProName = (a: Appointment): Appointment => ({
  ...a,
  professional_name: professionals.find((p) => String(p.id) === String(a.professional_id))?.name,
});

function me(): Me | null {
  if (!session) return null;
  const profile =
    session.role === "professional"
      ? session.email === "pro@demo.tn"
        ? pro1()
        : session.profile
      : session.profile;
  return {
    id: session.id,
    role: session.role,
    email: session.email,
    profile_completed: !!profile,
    name: profile?.name ?? null,
  };
}
const requireAuth = () => {
  if (!session) throw new MockHttpError(401, { message: "Non authentifié" });
  return session;
};
const currentProfile = (): Profile | null => {
  const s = requireAuth();
  if (s.role === "professional" && s.email === "pro@demo.tn") {
    const { id: _i, services: _s, availability: _a, ...p } = pro1();
    return p;
  }
  return s.profile;
};

function chat(body: {
  conversation_id?: string;
  professional_id: string | number;
  message: string;
}): ChatResponse {
  let id = body.conversation_id;
  let conv = id ? conversations.get(id) : undefined;
  if (!conv || !id) {
    id = `conv-${Date.now()}`;
    conv = {
      proId: body.professional_id,
      step: 0,
      proposals: ["10:00", "14:30", "16:00"],
      messages: [],
    };
    conversations.set(id, conv);
  }
  conv.messages.push({ role: "user", text: body.message, created_at: new Date().toISOString() });
  const msg = body.message.toLowerCase();
  let res: Omit<ChatResponse, "conversation_id">;
  if (msg.includes("annul")) {
    const appt = appointments.find(
      (a) =>
        a.client_id === 1 &&
        String(a.professional_id) === String(conv!.proId) &&
        a.status === "confirmed" &&
        a.date >= today(),
    );
    if (appt) {
      appt.status = "cancelled";
      res = {
        reply: `C'est fait, votre rendez-vous du ${appt.date} à ${appt.start_time} est annulé.`,
        intent: "cancel_appointment",
        appointment: withProName(appt),
      };
    } else
      res = {
        reply: "Vous n'avez aucun rendez-vous à venir avec ce professionnel.",
        intent: "cancel_appointment",
      };
    conv.step = 0;
  } else if (conv.step === 0) {
    conv.step = 1;
    res = {
      reply: `Avec plaisir ! Je vous propose demain à ${conv.proposals[0]}. Est-ce que cela vous convient ?`,
      intent: "book_appointment",
      suggestions: [
        { label: "Oui", value: "Oui" },
        { label: "Non", value: "Non" },
        { label: "Autre horaire", value: "Autre horaire" },
        { label: "Annuler mon RDV", value: "Annuler mon RDV" },
      ],
    };
  } else if (/^(oui|ok|d'accord|ey|eyh|yes|نعم)/.test(msg.trim())) {
    const start = conv.proposals[0];
    const pro = professionals.find((p) => String(p.id) === String(conv!.proId));
    const svc = pro?.services[0];
    const p = session?.profile;
    const appt: Appointment = {
      id: nextId++,
      professional_id: conv.proId,
      client_id: 1,
      client_name: p?.name ?? "Client",
      client_phone: p?.phone ?? "",
      client_email: session?.email ?? "",
      service_id: svc?.id ?? null,
      service_name: svc?.name ?? null,
      date: addDays(1),
      start_time: start,
      end_time: addMin(start, svc?.duration_min ?? 30),
      status: "confirmed",
    };
    appointments.push(appt);
    conv.step = 0;
    res = {
      reply: "Parfait, votre rendez-vous est confirmé ✅",
      intent: "confirm_appointment",
      appointment: withProName(appt),
    };
  } else {
    conv.proposals.push(conv.proposals.shift()!);
    res = {
      reply: `Pas de souci. Que diriez-vous de demain à ${conv.proposals[0]} ?`,
      intent: "propose_other_slot",
      suggestions: [
        { label: "Oui", value: "Oui" },
        { label: "Autre horaire", value: "Autre horaire" },
      ],
    };
  }
  conv.messages.push({ role: "bot", text: res.reply, created_at: new Date().toISOString() });
  return { conversation_id: id, ...res };
}

const weekRange = () => {
  const d = new Date();
  const dow = (d.getDay() + 6) % 7;
  const start = new Date(d);
  start.setDate(d.getDate() - dow);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return [ymd(start), ymd(end)];
};
const proAppts = () => appointments.filter((a) => a.professional_id === 1);
const isMine = (a: Appointment) =>
  session?.role === "client"
    ? a.client_id === session.id && session.email === "client@demo.tn"
    : a.professional_id === 1;

export function resetMockSessionData() {
  accounts.splice(0, accounts.length, ...structuredClone(initialAccounts));
  professionals.splice(0, professionals.length, ...structuredClone(initialProfessionals));
  appointments = structuredClone(initialAppointments);
  session = null;
  conversations.clear();
}

export async function mockRequest(
  method: string,
  rawPath: string,
  body?: unknown,
): Promise<unknown> {
  await delay(rawPath.startsWith("/api/chat") && method === "POST" ? 900 : 200);
  const url = new URL(rawPath, "http://mock");
  const path = url.pathname.replace(/^\/api/, "");
  const q = url.searchParams;
  let m: RegExpMatchArray | null;

  if (path === "/auth/login" && method === "POST") {
    const loginBody = body as { email: string; role: Role; password: string };
    const acc = accounts.find(
      (a) =>
        a.email.toLowerCase() === String(loginBody.email).toLowerCase() &&
        a.role === loginBody.role,
    );
    if (!acc || acc.password !== loginBody.password)
      throw new MockHttpError(401, { message: "Email ou mot de passe incorrect." });
    session = acc;
    return me();
  }
  if (path === "/auth/register" && method === "POST") {
    const registerBody = body as { email: string; role: Role; password: string };
    if (
      accounts.some(
        (a) =>
          a.email.toLowerCase() === String(registerBody.email).toLowerCase() &&
          a.role === registerBody.role,
      )
    )
      throw new MockHttpError(422, {
        message: "Cet email est déjà utilisé.",
        errors: { email: "Cet email est déjà utilisé." },
      });
    const acc: Account = {
      id: nextId++,
      role: registerBody.role,
      email: registerBody.email,
      password: registerBody.password,
      profile: null,
    };
    accounts.push(acc);
    session = acc;
    return me();
  }
  if (path === "/auth/logout") {
    resetMockSessionData();
    return { ok: true };
  }
  if (path === "/auth/me") {
    requireAuth();
    return me();
  }
  if (path === "/auth/forgot-password" || path === "/auth/reset-password") return { ok: true };

  if (path === "/profile" && method === "GET") return currentProfile() ?? { name: "", phone: "" };
  if (path === "/profile" && method === "PUT") {
    const s = requireAuth();
    const profileBody = body as Partial<Profile>;
    if (s.role === "professional" && s.email === "pro@demo.tn") Object.assign(pro1(), profileBody);
    else {
      const current = s.profile ?? { name: "", phone: "" };
      s.profile = {
        ...current,
        ...profileBody,
        name: profileBody.name ?? current.name,
        phone: profileBody.phone ?? current.phone,
      };
    }
    return me();
  }
  if (path === "/profile/photo" && method === "POST") return { photo_url: "" };
  if (path === "/profile/photo" && method === "DELETE") {
    const p = currentProfile();
    if (p) {
      if (session?.email === "pro@demo.tn") pro1().photo_url = undefined;
      else if (session?.profile) session.profile.photo_url = undefined;
    }
    return { ok: true };
  }

  if (path === "/dashboard/client") {
    requireAuth();
    const p = currentProfile();
    const optional: [keyof Profile, string][] = [
      ["city", "Ville"],
      ["address", "Adresse"],
      ["job", "Profession"],
      ["photo_url", "Photo"],
    ];
    const missing = optional.filter(([k]) => !p?.[k]).map(([, l]) => l);
    const upcoming = appointments
      .filter((a) => isMine(a) && a.status === "confirmed" && a.date >= today())
      .sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time));
    return {
      next_appointment: upcoming[0] ? withProName(upcoming[0]) : null,
      profile_completion: Math.round(
        ((2 + optional.length - missing.length) / (2 + optional.length)) * 100,
      ),
      missing_fields: missing,
    };
  }
  if (path === "/dashboard/pro") {
    requireAuth();
    const [ws, we] = weekRange();
    const list = proAppts();
    const upcoming = list
      .filter((a) => a.status === "confirmed" && a.date >= today())
      .sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time));
    return {
      today: list.filter((a) => a.date === today() && a.status !== "cancelled"),
      week_count: list.filter((a) => a.date >= ws && a.date <= we && a.status !== "cancelled")
        .length,
      cancelled_week: list.filter((a) => a.date >= ws && a.date <= we && a.status === "cancelled")
        .length,
      next: upcoming[0] ?? null,
      pending: list.filter((a) => a.status === "pending"),
    };
  }

  if (path === "/professionals") {
    const term = (q.get("q") ?? "").toLowerCase();
    const spec = (q.get("specialty") ?? "").toLowerCase();
    const city = (q.get("city") ?? "").toLowerCase();
    return professionals
      .filter(
        (p) =>
          !term ||
          p.name.toLowerCase().includes(term) ||
          (p.specialty ?? "").toLowerCase().includes(term),
      )
      .filter((p) => !spec || (p.specialty ?? "").toLowerCase() === spec)
      .filter((p) => !city || (p.city ?? "").toLowerCase() === city)
      .map(({ availability: _a, ...p }) => p);
  }
  if ((m = path.match(/^\/professionals\/(\d+)$/))) {
    const p = professionals.find((x) => x.id === Number(m![1]));
    if (!p) throw new MockHttpError(404, { message: "Professionnel introuvable" });
    return p;
  }

  if (path === "/chat" && method === "GET") {
    requireAuth();
    return { conversation_id: null, messages: [] };
  }
  if (path === "/chat" && method === "POST") {
    requireAuth();
    return chat(body as Parameters<typeof chat>[0]);
  }
  if ((m = path.match(/^\/chat\/(.+)$/))) {
    const conv = conversations.get(decodeURIComponent(m[1]));
    if (!conv) throw new MockHttpError(404, { message: "Conversation introuvable" });
    return { messages: conv.messages };
  }

  if (path === "/appointments" && method === "GET") {
    requireAuth();
    const start = q.get("start")?.slice(0, 10);
    const end = q.get("end")?.slice(0, 10);
    return appointments
      .filter(isMine)
      .filter(
        (a) => a.status !== "archived" && (!start || a.date >= start) && (!end || a.date <= end),
      )
      .map(withProName);
  }
  if (path === "/appointments" && method === "POST") {
    const appointmentBody = body as NewAppointmentInput;
    const conflict = proAppts().find(
      (a) =>
        ["confirmed", "pending"].includes(a.status) &&
        a.date === appointmentBody.date &&
        a.start_time === appointmentBody.start_time,
    );
    if (conflict) throw new MockHttpError(409, { message: "Ce créneau est déjà pris" });
    const svc = pro1().services.find((s) => s.id === appointmentBody.service_id);
    const appt: Appointment = {
      id: nextId++,
      professional_id: 1,
      client_id: null,
      client_name: appointmentBody.client_name,
      client_phone: appointmentBody.client_phone,
      client_email: appointmentBody.client_email,
      service_id: svc?.id ?? null,
      service_name: svc?.name ?? null,
      date: appointmentBody.date,
      start_time: appointmentBody.start_time,
      end_time: addMin(appointmentBody.start_time, svc?.duration_min ?? availability.slot_duration),
      status: "pending",
    };
    appointments.push(appt);
    return withProName(appt);
  }
  if ((m = path.match(/^\/appointments\/(\d+)$/)) && method === "PUT") {
    const appointmentBody = body as Pick<Appointment, "date" | "start_time">;
    const a = appointments.find((x) => x.id === Number(m![1]));
    if (!a) throw new MockHttpError(404, { message: "Rendez-vous introuvable" });
    const conflict = appointments.find(
      (x) =>
        x.id !== a.id &&
        x.professional_id === a.professional_id &&
        ["confirmed", "pending"].includes(x.status) &&
        x.date === appointmentBody.date &&
        x.start_time === appointmentBody.start_time,
    );
    if (conflict) throw new MockHttpError(409, { message: "Ce créneau est déjà pris" });
    const [h1, m1] = a.start_time.split(":").map(Number);
    const [h2, m2] = a.end_time.split(":").map(Number);
    Object.assign(a, {
      date: appointmentBody.date,
      start_time: appointmentBody.start_time,
      end_time: addMin(appointmentBody.start_time, h2 * 60 + m2 - h1 * 60 - m1),
    });
    return withProName(a);
  }
  if (
    (m = path.match(/^\/appointments\/(\d+)\/(cancel|accept|refuse|done|no-show)$/)) &&
    method === "POST"
  ) {
    const a = appointments.find((x) => x.id === Number(m![1]));
    if (!a) throw new MockHttpError(404, { message: "Rendez-vous introuvable" });
    const map: Record<string, AppointmentStatus> = {
      cancel: "cancelled",
      accept: "confirmed",
      refuse: "cancelled",
      done: "done",
      "no-show": "no_show",
    };
    a.status = map[m[2]];
    return withProName(a);
  }
  if ((m = path.match(/^\/appointments\/(\d+)\/archive$/)) && method === "POST") {
    const a = appointments.find((x) => x.id === Number(m![1]));
    if (!a) throw new MockHttpError(404, { message: "Rendez-vous introuvable" });
    if (!["confirmed", "cancelled", "reschedule_proposed"].includes(a.status)) {
      throw new MockHttpError(409, {
        message: "Un rendez-vous en attente ne peut pas être supprimé.",
      });
    }
    a.status = "archived";
    return withProName(a);
  }
  if ((m = path.match(/^\/appointments\/(\d+)\/propose-reschedule$/)) && method === "POST") {
    const rescheduleBody = body as { proposed_date: string; proposed_start_time: string };
    const a = appointments.find((x) => x.id === Number(m![1]));
    if (!a) throw new MockHttpError(404, { message: "Rendez-vous introuvable" });
    if (!["pending", "confirmed"].includes(a.status)) {
      throw new MockHttpError(409, { message: "Ce rendez-vous ne peut plus être reporté." });
    }
    a.proposed_date = rescheduleBody.proposed_date;
    a.proposed_start_time = rescheduleBody.proposed_start_time;
    a.status = "reschedule_proposed";
    notifications.unshift({
      id: nextId++,
      type: "reschedule_proposed",
      text: `Nouveau créneau proposé le ${rescheduleBody.proposed_date} à ${rescheduleBody.proposed_start_time}.`,
      created_at: new Date().toISOString(),
      read: false,
    });
    return withProName(a);
  }
  if ((m = path.match(/^\/appointments\/(\d+)\/accept-reschedule$/)) && method === "POST") {
    const a = appointments.find((x) => x.id === Number(m![1]));
    if (!a || a.status !== "reschedule_proposed" || !a.proposed_date || !a.proposed_start_time) {
      throw new MockHttpError(409, { message: "Aucune proposition de report à accepter." });
    }
    a.date = a.proposed_date;
    a.start_time = a.proposed_start_time;
    a.proposed_date = undefined;
    a.proposed_start_time = undefined;
    a.status = "confirmed";
    return withProName(a);
  }
  if ((m = path.match(/^\/appointments\/(\d+)\/decline-reschedule$/)) && method === "POST") {
    const a = appointments.find((x) => x.id === Number(m![1]));
    if (!a || a.status !== "reschedule_proposed") {
      throw new MockHttpError(409, { message: "Aucune proposition de report à refuser." });
    }
    a.proposed_date = undefined;
    a.proposed_start_time = undefined;
    a.status = "cancelled";
    return withProName(a);
  }

  if (path === "/services" && method === "GET") return pro1().services;
  if (path === "/services" && method === "POST") {
    const serviceBody = body as Omit<Service, "id">;
    const s: Service = {
      ...serviceBody,
      id: nextId++,
      active: serviceBody.active ?? true,
    };
    pro1().services.push(s);
    return s;
  }
  if ((m = path.match(/^\/services\/(\d+)$/))) {
    const id = Number(m[1]);
    if (method === "PUT") {
      const s = pro1().services.find((x) => x.id === id);
      if (s) Object.assign(s, body as Partial<Service>);
      return s;
    }
    if (method === "DELETE") {
      pro1().services = pro1().services.filter((x) => x.id !== id);
      return { ok: true };
    }
  }

  if (path === "/availability" && method === "GET") return availability;
  if (path === "/availability" && method === "PUT") {
    availability = body as AvailabilitySettings;
    pro1().availability = availability.days;
    return availability;
  }
  if (path === "/time-off" && method === "GET") return timeOff;
  if (path === "/time-off" && method === "POST") {
    const timeOffBody = body as Omit<TimeOff, "id">;
    const t = { id: nextId++, ...timeOffBody };
    timeOff = [...timeOff, t];
    return t;
  }
  if ((m = path.match(/^\/time-off\/(\d+)$/)) && method === "DELETE") {
    timeOff = timeOff.filter((t) => t.id !== Number(m![1]));
    return { ok: true };
  }

  if (path === "/holidays" && method === "GET")
    return holidaysFor(Number(q.get("year")) || new Date().getFullYear());
  if (path === "/holidays" && method === "POST") {
    const holidayBody = body as Pick<Holiday, "label" | "date">;
    const h: Holiday = { id: nextId++, enabled: true, is_fixed: false, ...holidayBody };
    holidays.push(h);
    return h;
  }
  if ((m = path.match(/^\/holidays\/(\d+)$/))) {
    const id = Number(m[1]);
    if (method === "PUT") {
      const holidayBody = body as Pick<Holiday, "enabled">;
      const h = holidays.find((x) => x.id === id);
      if (h) h.enabled = holidayBody.enabled;
      return h;
    }
    if (method === "DELETE") {
      holidays = holidays.filter((x) => x.id !== id);
      return { ok: true };
    }
  }

  if (path === "/booking-rules" && method === "GET") return rules;
  if (path === "/booking-rules" && method === "PUT") {
    rules = { ...rules, ...(body as Partial<BookingRules>) };
    return rules;
  }

  if (path === "/clients" && method === "GET") {
    return clientBase.map((c): ClientRow => {
      const list = proAppts().filter((a) => a.client_id === c.id);
      const past = list
        .filter((a) => a.status === "done")
        .map((a) => a.date)
        .sort();
      return {
        ...c,
        appointments_count: list.length,
        no_show_count: list.filter((a) => a.status === "no_show").length,
        last_visit: past[past.length - 1],
        note: clientNotes[c.id],
      };
    });
  }
  if ((m = path.match(/^\/clients\/(\d+)\/appointments$/)))
    return proAppts()
      .filter((a) => a.client_id === Number(m![1]))
      .map(withProName);
  if ((m = path.match(/^\/clients\/(\d+)\/note$/))) {
    const noteBody = body as { note?: string };
    const id = Number(m[1]);
    if (noteBody.note) clientNotes[id] = noteBody.note;
    else delete clientNotes[id];
    return { ok: true };
  }
  if ((m = path.match(/^\/clients\/(\d+)$/)) && method === "DELETE") {
    clientBase = clientBase.filter((c) => c.id !== Number(m![1]));
    return { ok: true };
  }

  if ((m = path.match(/^\/notifications\/(\d+)\/read$/)) && method === "POST") {
    const id = Number(m[1]);
    notifications = notifications.map((item) => (item.id === id ? { ...item, read: true } : item));
    return { ok: true };
  }
  if (path === "/notifications" && method === "GET") return notifications;
  if (path === "/notifications/read" && method === "POST") {
    notifications = notifications.map((n) => ({ ...n, read: true }));
    return { ok: true };
  }
  if (path === "/notifications" && method === "DELETE") {
    notifications = [];
    return { ok: true };
  }

  throw new MockHttpError(404, { message: `Route simulée inconnue : ${method} ${path}` });
}

export function mockIcs(a: Appointment): string {
  const d = a.date.replace(/-/g, "");
  const t = (x: string) => x.replace(":", "") + "00";
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//RDV Chatbot//FR",
    "BEGIN:VEVENT",
    `UID:rdv-${a.id}@simulation`,
    `DTSTART:${d}T${t(a.start_time)}`,
    `DTEND:${d}T${t(a.end_time)}`,
    `SUMMARY:Rendez-vous ${a.professional_name ?? ""}`.trim(),
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
}
