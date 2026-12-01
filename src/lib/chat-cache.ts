const ARABIC = /[\u0600-\u06FF]/;
const DERJA =
  /\b(nheb|n7eb|n7jez|3aslema|3la|bech|chnouwa|chnoua|wa9t|mouch|fama|taw|nhar|salem|marhaba|marhba|merhba|ahla|labes|slm|aslema)\b/i;
const GREET_AR = [
  "السلام",
  "سلام",
  "سلم",
  "عسلامة",
  "عالسلامة",
  "أهلا",
  "اهلا",
  "مرحبا",
  "صباح الخير",
  "مساء الخير",
];
const GREET_WORD =
  /\b(?:bonjour|bonsoir|salut|coucou|hello|hi|hey|yo|marhba|marhaba|merhba|3aslema|aslema|salem|slm|ahla|ahlan|labes)\b/i;
const ABOUT =
  /qu['’]est[- ]ce que|c['’]est quoi|ce site|cette application|cette plateforme|cette clinique|what is this|what'?s this|about this (?:site|app)|شنوة|شنية|شنو هذا|ما هذا|ما هو هذا/i;
const HOURS =
  /horaires?(?:\s+d['’ ]?ouverture)?|heures?\s+d['’ ]?ouverture|opening hours|when (?:do you|are you) open|أوقات العمل|أوقات الفتح|وقت العمل|وقتاش/i;
const HOW =
  /comment (?:puis-je |je peux )?(?:prendre|r[eé]server|demander)|how (?:to|do i|can i) book|kifech|كيف (?:أحجز|آخذ|اخذ)|كيفاش/i;
const BOOK =
  /rendez[- ]?vous|\brdv\b|reserv|je veux|je voudrais|je souhaite|j'aimerais|nheb|n7eb|موعد|نحب|ناخذ|حجز/i;
const EN = /\b(?:hello|hi|hey|what|how|hours|opening|please|thanks|book)\b/i;
const FR = /\b(?:bonjour|bonsoir|salut|horaire|rendez|comment|quoi|prendre|cabinet|ouvert)\b/i;
const CLOCK =
  /(?<!\d)(?:[01]?\d|2[0-3])\s*[:hH]\s*[0-5]\d|(?<!\d)(?:[01]?\d|2[0-3])\s*h\b|(?:^|[\s])(?:à|a|vers|pour)\s+(?:[01]?\d|2[0-3])(?!\s*[:hH\d])/i;
const DAY =
  /\b(?:le|jour)\s+\d{1,2}\b|\b\d{1,2}(?:er)?\s+(?:janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre)\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\b/i;
const MINUTES = /(?<!\d)(?:[01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)(?!\d)/g;

const MINUTE_RULE =
  "Impossible, les rendez-vous sont fixés uniquement à l'heure pile (ex: 08:00, 09:00, 10:00... jusqu'à 16:00). Les minutes ne sont pas acceptées.";
const MINUTE_RULE_AR =
  "مستحيل، المواعيد تُحدَّد فقط في الساعة الكاملة (مثلاً 08:00، 09:00، 10:00 حتى 16:00). الدقائق غير مقبولة.";

function fold(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function language(message: string): "ar" | "en" | "fr" {
  if (ARABIC.test(message) || DERJA.test(message)) return "ar";
  const folded = fold(message);
  if (/\b(?:marhba|merhba|3aslema|aslema|salem|slm|ahla|labes)\b/.test(folded)) return "ar";
  if (EN.test(message) && !FR.test(folded)) return "en";
  return "fr";
}

function hasOffHourMinutes(message: string) {
  MINUTES.lastIndex = 0;
  for (const match of message.matchAll(MINUTES)) {
    if (match[1] !== "00") return true;
  }
  return false;
}

function isShortGreeting(message: string) {
  const folded = fold(message);
  if (!GREET_AR.some((token) => message.includes(token)) && !GREET_WORD.test(folded)) return false;
  const words = message.match(/[0-9A-Za-zÀ-ÿ\u0600-\u06FF]+/g) ?? [];
  return words.length <= 8 && message.trim().length <= 80;
}

export function instantChatReply(
  message: string,
  doctorName?: string,
  specialty?: string,
): string | null {
  const text = message.trim();
  if (!text) return null;
  if (hasOffHourMinutes(text))
    return ARABIC.test(text) || DERJA.test(text) ? MINUTE_RULE_AR : MINUTE_RULE;
  if (CLOCK.test(text) || DAY.test(text)) return null;

  const folded = fold(text);
  const about = ABOUT.test(folded) || ABOUT.test(text);
  const hours = HOURS.test(folded) || HOURS.test(text);
  const how = HOW.test(folded) || HOW.test(text);
  if (BOOK.test(folded) && !(about || hours || how)) return null;

  const lang = language(text);
  const name = doctorName?.trim() || "votre médecin";
  const field = specialty?.trim() || "médecin";
  if (how) {
    return {
      fr: "Écrivez le jour et l'heure, par exemple « le 13 novembre à 10:00 ». Si le créneau est ouvert, la demande est envoyée au médecin.",
      en: 'Write the day and the time, for example "13 November at 10:00". If the slot is open, the request is sent to the doctor.',
      ar: "اكتبوا اليوم والساعة، مثلاً « 13 نوفمبر على الساعة 10:00 ». إذا كان الوقت مفتوحاً، يُرسل الطلب إلى الطبيب.",
    }[lang];
  }
  if (hours) {
    return {
      fr: "Le cabinet est ouvert du lundi au samedi, de 08:00 à 17:00. Les rendez-vous commencent à l'heure, entre 08:00 et 16:00.",
      en: "The clinic is open Monday to Saturday, from 08:00 to 17:00. Appointments start on the hour, between 08:00 and 16:00.",
      ar: "العيادة مفتوحة من الاثنين إلى السبت، من 08:00 إلى 17:00. المواعيد تبدأ في ساعة كاملة بين 08:00 و16:00.",
    }[lang];
  }
  if (about) {
    return {
      fr: `Cette application sert à demander un rendez-vous avec ${name}, ${field}. Le médecin confirme ensuite la demande.`,
      en: `This application is for requesting an appointment with ${name}, ${field}. The doctor then confirms the request.`,
      ar: `هذا التطبيق لطلب موعد مع ${name}، ${field}. الطبيب يؤكد الطلب بعد ذلك.`,
    }[lang];
  }
  if (isShortGreeting(text)) {
    return {
      fr: `Bonjour. Je suis l'assistant de ${name}. Dites-moi le jour et l'heure, ou posez une question sur le cabinet.`,
      en: `Hello. I am the assistant for ${name}. Tell me a day and a time, or ask about the clinic.`,
      ar: `مرحباً. أنا مساعد ${name}. قولوا اليوم والساعة، أو اسألوا عن العيادة.`,
    }[lang];
  }
  return null;
}
