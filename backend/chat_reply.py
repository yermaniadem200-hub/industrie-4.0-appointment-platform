"""Chat answers grounded on the fresh specialist dossier.

A pending appointment is inserted here, never by the model, when the patient
names one real open day and one real open hour.
"""

from __future__ import annotations

import json
import os
import re
import warnings
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeout
from datetime import date, datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import and_, or_, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

warnings.filterwarnings("ignore", message="Field name .* shadows an attribute in parent")
warnings.filterwarnings("ignore", message="there are non-text parts")
from google import genai
from google.genai import types

import models
from chat_context import WEEKDAYS, SpecialistDossier, build_specialist_dossier

TUNIS = ZoneInfo("Africa/Tunis")
GEMINI_TIMEOUT_MS = 35_000
GEMINI_TIMEOUT_S = 40
MODEL = os.getenv("GEMINI_MODEL", "gemini-3.6-flash").strip() or "gemini-3.6-flash"
API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
INTENTS = {"greeting", "info", "availability", "invalid_slot", "booking_refused", "out_of_scope"}

TIME_RE = re.compile(r"(?<!\d)([01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)(?!\d)")
IMPOSSIBLE_HOUR_RE = re.compile(r"(?<!\d)([2-9]\d)\s*h\b", re.IGNORECASE)
WEEKDAY_RES = (
    (0, re.compile(r"lundi|الإثنين|الاثنين|الاتنين|lethnin|lathnin", re.IGNORECASE)),
    (1, re.compile(r"mardi|الثلاثاء|tletha|thletha|thlatha", re.IGNORECASE)),
    (2, re.compile(r"mercredi|الأربعاء|الاربعاء|erbe3a|erbea", re.IGNORECASE)),
    (3, re.compile(r"jeudi|الخميس|khamis", re.IGNORECASE)),
    (4, re.compile(r"vendredi|الجمعة|jem3a|jomaa", re.IGNORECASE)),
    (5, re.compile(r"samedi|السبت|sebt", re.IGNORECASE)),
    (6, re.compile(r"dimanche|الأحد|الاحد|ahad", re.IGNORECASE)),
)
NEGATION_RE = re.compile(
    r"\bpas\b|n['’]est pas|impossible|n['’]existe pas|\bferm[eé]e?s?\b|indisponible|\baucun\b|\bne peux\b|"
    r"غير|ليس|مغلق|لا يوجد|ما\s|مش |موش |\bmouch\b|\bmahouch\b|fama chay|ma fama",
    re.IGNORECASE,
)


class _ModelTextError(Exception):
    pass
BOOKED_RE = re.compile(
    r"rendez-vous (?:est|a été) (?:confirmé|enregistré)|j['’]ai réservé|j['’]ai pris le rendez-vous|"
    r"تم تأكيد|تم الحجز|حجزت لك",
    re.IGNORECASE,
)
DERJA_RE = re.compile(
    r"\b(nheb|n7eb|n7jez|3aslema|3la|lethnin|bech|chnouwa|chnoua|wa9t|mouch|fama|taw|nhar|mawjoud|"
    r"salem|marhaba|ahla|labes|yaatik|baraka)\b",
    re.IGNORECASE,
)
ARABIC_RE = re.compile(r"[\u0600-\u06FF]")

_client: genai.Client | None = None


_SLOT_RE = re.compile(r"^(\d{4}-\d{2}-\d{2}) ([01]\d|2[0-3]):00$")
_CONFIRM_RE = re.compile(
    r"^(?:je confirme|oui(?:,| je confirme)?|confirmer)(?:\s+le)?\s+(\d{4}-\d{2}-\d{2})\s+([01]\d|2[0-3]):00$",
    re.IGNORECASE,
)
_YES_RE = re.compile(r"^(?:oui|oui,? je confirme|je confirme|confirmer)[.!]?$", re.IGNORECASE)

_GREET_AR = (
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
)
_GREET_WORD_RE = re.compile(
    r"\b(?:bonjour|bonsoir|salut|coucou|hello|hi|hey|yo|marhba|marhaba|merhba|"
    r"3aslema|aslema|salem|slm|ahla|ahlan|labes)\b",
    re.IGNORECASE,
)
_FAQ_ABOUT_RE = re.compile(
    r"qu['’]est[- ]ce que|c['’]est quoi|ce site|cette application|cette plateforme|"
    r"what is this|what'?s this|about this (?:site|app)|cette clinique|"
    r"شنوة|شنية|شنو هذا|ما هذا|ما هو هذا",
    re.IGNORECASE,
)
_FAQ_HOURS_RE = re.compile(
    r"horaires?(?:\s+d['’ ]?ouverture)?|heures?\s+d['’ ]?ouverture|opening hours|"
    r"when (?:do you|are you) open|أوقات العمل|أوقات الفتح|وقت العمل|وقتاش",
    re.IGNORECASE,
)
_FAQ_HOW_RE = re.compile(
    r"comment (?:puis-je |je peux )?(?:prendre|r[eé]server|demander)|how (?:to|do i|can i) book|"
    r"kifech|كيف (?:أحجز|آخذ|اخذ)|كيفاش",
    re.IGNORECASE,
)
_EN_HINT_RE = re.compile(
    r"\b(?:hello|hi|hey|what|how|hours|opening|please|thanks|book)\b",
    re.IGNORECASE,
)
_FR_HINT_RE = re.compile(
    r"\b(?:bonjour|bonsoir|salut|horaire|rendez|comment|quoi|prendre|cabinet|ouvert)\b",
    re.IGNORECASE,
)


def _cache_lang(message: str) -> str:
    if ARABIC_RE.search(message) or DERJA_RE.search(message):
        return "ar"
    folded = _fold(_plain(message))
    if re.search(r"\b(?:marhba|merhba|3aslema|aslema|salem|slm|ahla|labes)\b", folded):
        return "ar"
    if _EN_HINT_RE.search(message) and not _FR_HINT_RE.search(folded):
        return "en"
    return "fr"


def _is_short_greeting(message: str) -> bool:
    folded = _fold(_plain(message))
    plain = _plain(message)
    if not any(token in plain for token in _GREET_AR) and not _GREET_WORD_RE.search(folded):
        return False
    words = re.findall(r"[0-9A-Za-zÀ-ÿ\u0600-\u06FF]+", plain)
    return len(words) <= 8 and len(plain.strip()) <= 80


def _cached_reply(message: str, dossier: SpecialistDossier) -> tuple[str, str] | None:
    """Instant answers for greetings and FAQs. Booking and clock times stay on the strict path."""
    if _spoken_dates(message) or _spoken_times(message):
        return None
    folded = _fold(_plain(message))
    about = _FAQ_ABOUT_RE.search(folded) or _FAQ_ABOUT_RE.search(message)
    hours = _FAQ_HOURS_RE.search(folded) or _FAQ_HOURS_RE.search(message)
    how = _FAQ_HOW_RE.search(folded) or _FAQ_HOW_RE.search(message)
    if _BOOK_INTENT_RE.search(folded) and not (about or hours or how):
        return None
    lang = _cache_lang(message)
    name = dossier.name
    specialty = dossier.specialty or "médecin"
    if how:
        return (
            {
                "fr": "Écrivez le jour et l'heure, par exemple « le 13 novembre à 10:00 ». Si le créneau est ouvert, la demande est envoyée au médecin.",
                "en": "Write the day and the time, for example \"13 November at 10:00\". If the slot is open, the request is sent to the doctor.",
                "ar": "اكتبوا اليوم والساعة، مثلاً « 13 نوفمبر على الساعة 10:00 ». إذا كان الوقت مفتوحاً، يُرسل الطلب إلى الطبيب.",
            }[lang],
            "info",
        )
    if hours:
        return (
            {
                "fr": "Le cabinet est ouvert du lundi au samedi, de 08:00 à 17:00. Les rendez-vous commencent à l'heure, entre 08:00 et 16:00.",
                "en": "The clinic is open Monday to Saturday, from 08:00 to 17:00. Appointments start on the hour, between 08:00 and 16:00.",
                "ar": "العيادة مفتوحة من الاثنين إلى السبت، من 08:00 إلى 17:00. المواعيد تبدأ في ساعة كاملة بين 08:00 و16:00.",
            }[lang],
            "info",
        )
    if about:
        return (
            {
                "fr": f"Cette application sert à demander un rendez-vous avec {name}, {specialty}. Le médecin confirme ensuite la demande.",
                "en": f"This application is for requesting an appointment with {name}, {specialty}. The doctor then confirms the request.",
                "ar": f"هذا التطبيق لطلب موعد مع {name}، {specialty}. الطبيب يؤكد الطلب بعد ذلك.",
            }[lang],
            "info",
        )
    if _is_short_greeting(message):
        return (
            {
                "fr": f"Bonjour. Je suis l'assistant de {name}. Dites-moi le jour et l'heure, ou posez une question sur le cabinet.",
                "en": f"Hello. I am the assistant for {name}. Tell me a day and a time, or ask about the clinic.",
                "ar": f"مرحباً. أنا مساعد {name}. قولوا اليوم والساعة، أو اسألوا عن العيادة.",
            }[lang],
            "greeting",
        )
    return None


def answer(
    db: Session,
    *,
    client_id: UUID,
    specialist_id: UUID,
    conversation_id: UUID | None,
    message: str,
    client_email: str = "",
) -> dict:
    if not API_KEY:
        raise HTTPException(status_code=503, detail="L'assistant n'est pas configuré.")

    dossier = build_specialist_dossier(db, specialist_id)
    conversation = _conversation(db, client_id, specialist_id, conversation_id)
    user_row = models.MessageDB(conversation_id=conversation.id, role="user", text=message)
    db.add(user_row)
    db.flush()

    try:
        history = (
            db.query(models.MessageDB)
            .filter(models.MessageDB.conversation_id == conversation.id)
            .order_by(models.MessageDB.created_at, models.MessageDB.id)
            .all()
        )
        local = _local_turn(db, dossier, history, message, client_id, specialist_id, client_email)
        if local is None:
            cached = _cached_reply(message, dossier)
            if cached is None:
                reply, intent = _grounded_reply(dossier, history[-12:], message)
            else:
                reply, intent = cached
            appointment = None
        else:
            reply, intent, appointment = local
        db.add(models.MessageDB(conversation_id=conversation.id, role="bot", text=reply))
        conversation.updated_at = datetime.now(TUNIS)
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        print(f"[chat] {type(exc).__name__}: {public_error(exc)}")
        raise HTTPException(status_code=502, detail="L'assistant est momentanément indisponible.") from None

    return {
        "conversation_id": conversation.id,
        "reply": reply,
        "intent": intent,
        "suggestions": None,
        "appointment": appointment,
    }


def _fold(text: str) -> str:
    return text.lower().translate(_FOLD)


def _safe_date(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _plain(message: str) -> str:
    return message.translate(_AR_DIGIT_TRANS)


def _with_daypart(hour: int, tail: str) -> int:
    if "مساء" in tail and 1 <= hour <= 11:
        return hour + 12
    if "صباح" in tail and hour == 12:
        return 0
    return hour


def _spoken_times(message: str) -> list[str]:
    text = _plain(message)
    seen: list[str] = []

    def add(hour: int, minute: int = 0) -> None:
        if not 0 <= hour <= 23 or not 0 <= minute <= 59:
            return
        value = f"{hour:02d}:{minute:02d}"
        if value not in seen:
            seen.append(value)

    for match in TIME_RE.finditer(text):
        add(int(match.group(1)), int(match.group(2)))
    for match in _BARE_HOUR_RE.finditer(text):
        add(int(match.group(1)))
    occupied: list[tuple[int, int]] = []
    for word, hour in _AR_HOUR_WORDS:
        start = 0
        while True:
            found = text.find(word, start)
            if found < 0:
                break
            end = found + len(word)
            if any(not (end <= left or found >= right) for left, right in occupied):
                start = end
                continue
            occupied.append((found, end))
            add(_with_daypart(hour, text[found : end + 16]))
            start = end
    for match in _AR_DIGIT_HOUR_RE.finditer(text):
        raw = match.group(1) or match.group(2)
        add(_with_daypart(int(raw), text[match.start() : match.end() + 12]))
    for match in _LOOSE_HOUR_RE.finditer(text):
        add(int(match.group(1)))
    return seen


def _spoken_dates(message: str) -> list[date]:
    text = _plain(message)
    folded = _fold(text)
    today = datetime.now(TUNIS).date()
    found: list[date] = []

    def add(value: date | None) -> None:
        if value is not None and value not in found:
            found.append(value)

    for match in _ISO_DAY_RE.finditer(text):
        add(_safe_date(int(match.group(1)), int(match.group(2)), int(match.group(3))))
    for match in _FR_DAY_RE.finditer(folded):
        month = _MONTHS[match.group(2).lower()]
        year = int(match.group(3)) if match.group(3) else today.year
        parsed = _safe_date(year, month, int(match.group(1)))
        if parsed is not None and match.group(3) is None and parsed < today:
            parsed = _safe_date(year + 1, month, int(match.group(1)))
        add(parsed)
    for match in _AR_DAY_RE.finditer(text):
        month = _AR_MONTHS[match.group(2)]
        parsed = _safe_date(today.year, month, int(match.group(1)))
        if parsed is not None and parsed < today:
            parsed = _safe_date(today.year + 1, month, int(match.group(1)))
        add(parsed)
    for match in _SLASH_DAY_RE.finditer(text):
        raw_year = match.group(3)
        year = today.year if raw_year is None else int(raw_year)
        if raw_year is not None and len(raw_year) == 2:
            year += 2000
        parsed = _safe_date(year, int(match.group(2)), int(match.group(1)))
        if parsed is not None and raw_year is None and parsed < today:
            parsed = _safe_date(year + 1, int(match.group(2)), int(match.group(1)))
        add(parsed)
    for match in _BARE_DAY_RE.finditer(text):
        number = int(match.group(1))
        parsed = _safe_date(today.year, today.month, number)
        if parsed is not None and parsed < today:
            month = today.month + 1
            year = today.year
            if month == 13:
                month, year = 1, year + 1
            parsed = _safe_date(year, month, number)
        add(parsed)
    return found


def _in_language(message: str, french: str, arabic: str) -> str:
    return arabic if _wants_arabic(message) else french


def _patient_when(day: date, start: str, arabic: bool) -> str:
    if arabic:
        return f"{day.day} {_MONTH_AR[day.month]} على الساعة {start}"
    number = "1er" if day.day == 1 else str(day.day)
    return f"{number} {_MONTH_FR[day.month]} à {start}"


def _interpret_booking(message: str):
    """One date and one hour are enough to book. A pure availability question stays with the model."""
    folded = _fold(_plain(message))
    if _BOOK_NEGATION_RE.search(folded):
        return None
    days = _spoken_dates(message)
    times = _spoken_times(message)
    if len(days) != 1 or len(times) != 1:
        return None
    if _AVAILABILITY_ONLY_RE.search(folded) and not _BOOK_INTENT_RE.search(folded):
        return None
    day, start = days[0], times[0]
    hour, minute = (int(part) for part in start.split(":"))
    if minute != 0:
        return ("reject", _off_minute_reply(message))
    if not 8 <= hour <= 16:
        return ("reject", _closed_hour_reply(message))
    return ("book", day, start)


def _off_minute_reply(message: str) -> str:
    return _in_language(
        message,
        "Impossible, les rendez-vous sont fixés uniquement à l'heure pile (ex: 08:00, 09:00, 10:00... jusqu'à 16:00). Les minutes ne sont pas acceptées.",
        "مستحيل، المواعيد تُحدَّد فقط في الساعة الكاملة (مثلاً 08:00، 09:00، 10:00 حتى 16:00). الدقائق غير مقبولة.",
    )


def _has_off_minutes(message: str) -> bool:
    return any(int(start.split(":")[1]) != 0 for start in _spoken_times(message))


def _closed_hour_reply(message: str) -> str:
    return _in_language(
        message,
        "Impossible, le médecin n'est pas disponible à cette heure. Ce créneau n'est pas ouvert.",
        "مستحيل، الطبيب غير متاح في هذه الساعة. هذا التوقيت غير مفتوح.",
    )


def _closed_day_reply(message: str) -> str:
    return _in_language(
        message,
        "Impossible, le cabinet est fermé ce jour-là.",
        "مستحيل، العيادة مغلقة في هذا اليوم.",
    )


def _opening_problem(day: date, start: str, dossier: SpecialistDossier, message: str) -> str | None:
    hour, minute = (int(part) for part in start.split(":"))
    if minute != 0:
        return _off_minute_reply(message)
    if not 8 <= hour <= 16:
        return _closed_hour_reply(message)
    start_at = datetime.combine(day, datetime.strptime(start, "%H:%M").time(), tzinfo=TUNIS)
    if start_at <= datetime.now(TUNIS):
        return _in_language(message, "Cette date est déjà passée.", "هذا الموعد قد فات.")
    open_days = {window.weekday for window in dossier.availability}
    if day.weekday() not in open_days:
        return _closed_day_reply(message)
    return None


def _day_shut(db: Session, specialist_id: UUID, day: date, dossier: SpecialistDossier) -> bool:
    """Sunday, a full-day closure, or a day whose every bookable hour was blocked."""
    if day.weekday() not in {window.weekday for window in dossier.availability}:
        return True
    full_day = (
        db.query(models.AvailabilityExceptionDB)
        .filter(
            models.AvailabilityExceptionDB.professional_id == specialist_id,
            models.AvailabilityExceptionDB.exception_date == day,
            or_(
                models.AvailabilityExceptionDB.start_time.is_(None),
                models.AvailabilityExceptionDB.end_time.is_(None),
            ),
        )
        .first()
    )
    if full_day is not None:
        return True
    day_start = datetime.combine(day, time.min, tzinfo=TUNIS)
    blocks = (
        db.query(models.BlockedSlotDB)
        .filter(
            models.BlockedSlotDB.doctor_id == specialist_id,
            models.BlockedSlotDB.start_time < day_start + timedelta(days=1),
            models.BlockedSlotDB.end_time > day_start,
        )
        .all()
    )
    partials = (
        db.query(models.AvailabilityExceptionDB)
        .filter(
            models.AvailabilityExceptionDB.professional_id == specialist_id,
            models.AvailabilityExceptionDB.exception_date == day,
            models.AvailabilityExceptionDB.start_time.is_not(None),
            models.AvailabilityExceptionDB.end_time.is_not(None),
        )
        .all()
    )

    def covers(hour: int) -> bool:
        start_at = datetime.combine(day, time(hour, 0), tzinfo=TUNIS)
        end_at = start_at + timedelta(minutes=30)
        for block in blocks:
            if block.start_time < end_at and block.end_time > start_at:
                return True
        for item in partials:
            begin = datetime.combine(day, item.start_time, tzinfo=TUNIS)
            finish = datetime.combine(day, item.end_time, tzinfo=TUNIS)
            if begin < end_at and finish > start_at:
                return True
        return False

    return bool(blocks or partials) and all(covers(hour) for hour in range(8, 17))


def _incomplete_booking(db: Session, dossier: SpecialistDossier, message: str, specialist_id: UUID):
    """Answer before the model when the hour could be mistaken for a day, or the day is shut."""
    folded = _fold(_plain(message))
    if _BOOK_NEGATION_RE.search(folded):
        return None
    days = _spoken_dates(message)
    times = _spoken_times(message)
    if len(times) == 1 and len(days) == 0:
        start = times[0]
        if int(start.split(":")[1]) != 0:
            return _off_minute_reply(message), "invalid_slot", None
        return (
            _in_language(
                message,
                f"J'ai noté l'heure {start}. Quel jour souhaitez-vous ?",
                f"سجّلت الساعة {start}. ما هو اليوم الذي تريدونه؟",
            ),
            "info",
            None,
        )
    if len(days) == 1 and len(times) == 0 and _day_shut(db, specialist_id, days[0], dossier):
        return _closed_day_reply(message), "invalid_slot", None
    return None


def _commit_booking(db: Session, client_id: UUID, specialist_id: UUID, message: str, day: date, start: str, client_email: str):
    appointment, _fresh = _book_pending(db, client_id, specialist_id, day, start, client_email)
    if appointment is None:
        return (
            _in_language(message, "Ce créneau n'est pas libre.", "هذا التوقيت غير متاح."),
            "invalid_slot",
            None,
        )
    return (
        _in_language(
            message,
            f"J'ai bien enregistré votre demande pour le {_patient_when(day, start, False)} "
            "et je l'ai transmise au médecin. Elle est en attente de confirmation.",
            f"سجّلت طلبكم ليوم {_patient_when(day, start, True)} وأرسلته إلى الطبيب. وهو في انتظار التأكيد.",
        ),
        "booking_pending",
        appointment,
    )


def _local_turn(db, dossier, history, message, client_id, specialist_id, client_email):
    """Book the day and hour the patient named, when that slot is really open."""
    if _has_off_minutes(message):
        return _off_minute_reply(message), "invalid_slot", None
    chosen = _confirmed_slot(message, history) or _selected_slot(message)
    if chosen is None:
        decision = _interpret_booking(message)
        if decision is None:
            return _incomplete_booking(db, dossier, message, specialist_id)
        if decision[0] == "reject":
            return decision[1], "invalid_slot", None
        chosen = (decision[1], decision[2])
    day, start = chosen
    if _day_shut(db, specialist_id, day, dossier):
        return _closed_day_reply(message), "invalid_slot", None
    problem = _opening_problem(day, start, dossier, message)
    if problem:
        return problem, "invalid_slot", None
    return _commit_booking(db, client_id, specialist_id, message, day, start, client_email)


def _confirmed_slot(message: str, history: list[models.MessageDB]) -> tuple[date, str] | None:
    match = _CONFIRM_RE.match(message.strip())
    if match:
        return date.fromisoformat(match.group(1)), f"{int(match.group(2)):02d}:00"
    if not _YES_RE.match(message.strip()):
        return None
    for item in reversed(history[:-1]):
        if item.role != "user":
            continue
        selected = _selected_slot(item.text)
        if selected is not None:
            return selected
        break
    return None


def _selected_slot(message: str) -> tuple[date, str] | None:
    match = _SLOT_RE.match(message.strip())
    if not match:
        return None
    return date.fromisoformat(match.group(1)), f"{int(match.group(2)):02d}:00"


def _matching_slot(dossier: SpecialistDossier, day: date, start: str):
    for service in dossier.services:
        for slot in service.free_slots:
            if slot.date == day and slot.start_time == start:
                return service, slot
    return None


def _when(day: date, start: str) -> str:
    return f"{WEEKDAYS[day.weekday()].lower()} {day.strftime('%d/%m/%Y')} à {start}"


def _book_pending(db: Session, client_id: UUID, specialist_id: UUID, day: date, start: str, client_email: str):
    """Recalculate under a row lock, then insert status pending. Returns (payload, fresh dossier)."""
    locked = db.execute(
        text("SELECT profile_id FROM specialists WHERE profile_id = :id FOR UPDATE"),
        {"id": specialist_id},
    ).first()
    if locked is None:
        raise HTTPException(status_code=404, detail="Professional not found")
    today = datetime.now(TUNIS).date()
    ahead = (day - today).days
    if ahead < 0 or ahead > 120:
        return None, build_specialist_dossier(db, specialist_id)
    dossier = build_specialist_dossier(db, specialist_id, days=max(14, ahead + 1))
    match = _matching_slot(dossier, day, start)
    if match is None:
        return None, dossier
    service, _slot = match
    start_at = datetime.combine(day, datetime.strptime(start, "%H:%M").time(), tzinfo=TUNIS)
    end_at = start_at + timedelta(minutes=service.duration_min)
    conflict = (
        db.query(models.AppointmentDB)
        .filter(
            models.AppointmentDB.specialist_id == specialist_id,
            models.AppointmentDB.status.in_(("pending", "confirmed", "reschedule_proposed")),
            or_(
                and_(models.AppointmentDB.starts_at < end_at, models.AppointmentDB.ends_at > start_at),
                and_(
                    models.AppointmentDB.proposed_starts_at.is_not(None),
                    models.AppointmentDB.proposed_ends_at.is_not(None),
                    models.AppointmentDB.proposed_starts_at < end_at,
                    models.AppointmentDB.proposed_ends_at > start_at,
                ),
            ),
        )
        .with_for_update()
        .first()
    )
    blocked = (
        db.query(models.BlockedSlotDB)
        .filter(
            models.BlockedSlotDB.doctor_id == specialist_id,
            models.BlockedSlotDB.start_time < end_at,
            models.BlockedSlotDB.end_time > start_at,
        )
        .with_for_update()
        .first()
    )
    if conflict is not None or blocked is not None:
        return None, build_specialist_dossier(db, specialist_id)

    profile = db.query(models.ProfileDB).filter(models.ProfileDB.id == client_id).first()
    client_name = profile.full_name if profile and profile.full_name else "Un patient"
    nested = db.begin_nested()
    try:
        item = models.AppointmentDB(
            specialist_id=specialist_id,
            client_id=client_id,
            starts_at=start_at,
            ends_at=end_at,
            status="pending",
            client_note=(client_email or "").strip() or None,
        )
        db.add(item)
        db.flush()
        db.add(
            models.AppointmentEventDB(
                appointment_id=item.id,
                actor_id=client_id,
                to_status="pending",
            )
        )
        db.add(
            models.NotificationDB(
                user_id=specialist_id,
                type="appointment_pending",
                text=(
                    f"{client_name} a demandé un rendez-vous le "
                    f"{day.strftime('%d/%m/%Y')} à {start}. "
                    "Cette demande est en attente de votre validation."
                ),
                is_read=False,
            )
        )
        nested.commit()
    except IntegrityError:
        nested.rollback()
        return None, build_specialist_dossier(db, specialist_id)

    return (
        {
            "id": str(item.id),
            "professional_id": str(specialist_id),
            "client_id": str(client_id),
            "client_name": client_name,
            "client_phone": (profile.phone or "") if profile else "",
            "client_email": (client_email or "").strip(),
            "service_id": None,
            "service_name": service.name,
            "date": day.isoformat(),
            "start_time": start,
            "end_time": end_at.strftime("%H:%M"),
            "status": "pending",
            "professional_name": dossier.name,
        },
        dossier,
    )


_STALE_BOT = re.compile(
    r"AAAA-MM-JJ|parmi les créneaux réellement libres|Je ne choisis pas d'horaire|phrase exacte|"
    r"sélectionner ce jour|juste à gauche|Je reste à votre disposition|dans la liste|يسعدني مساعدتك",
    re.IGNORECASE,
)


_OFFER_RE = re.compile(
    r"je (?:vous |te )?(?:propose|sugg[eè]re|recommande)|je peux vous proposer|que diriez-vous",
    re.IGNORECASE,
)
_ASKS_SLOTS_RE = re.compile(
    r"cr[eé]neaux?\s+libres|disponibilit[eé]s?|quels cr[eé]neaux|quelles heures|heures libres",
    re.IGNORECASE,
)
_ASKS_HOURS_RE = re.compile(
    r"horaires?\s+d['’ ]?ouverture|heures?\s+d['’ ]?ouverture|(?:êtes|etes)[- ]vous ouvert",
    re.IGNORECASE,
)
_BARE_HOUR_RE = re.compile(r"(?<!\d)([01]?\d|2[0-3])\s*h(?!\d)", re.IGNORECASE)
_ISO_DAY_RE = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")
_FR_DAY_RE = re.compile(
    r"\b(\d{1,2})(?:er)?\s+"
    r"(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)"
    r"(?:\s+(\d{4}))?\b",
    re.IGNORECASE,
)
_SLASH_DAY_RE = re.compile(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?\b")
_BARE_DAY_RE = re.compile(r"\b(?:le|jour)\s+(\d{1,2})\b(?!\s*[:hH])", re.IGNORECASE)
_LIST_NUDGE_RE = re.compile(
    r"dans la liste|rendez-vous disponibles|v[eé]rifiez les|consultez le calendrier|\bcalendrier\b",
    re.IGNORECASE,
)
_BOOK_INTENT_RE = re.compile(
    r"rendez[- ]?vous|\brdv\b|reserv|je veux|je voudrais|je souhaite|j'aimerais|nheb|n7eb|n7jez|موعد|نحب|ناخذ|حجز",
    re.IGNORECASE,
)
_BOOK_NEGATION_RE = re.compile(r"\b(pas|non|annul)\b|ما\s*نحب|مش\s*نحب|لا أريد", re.IGNORECASE)
_AVAILABILITY_ONLY_RE = re.compile(
    r"\blibre\b|disponib|possibl|\bouvert\b|متاح|فاضي|مفتوح",
    re.IGNORECASE,
)
_LOOSE_HOUR_RE = re.compile(
    r"(?<![0-9A-Za-zÀ-ÿ])(?:à|a|vers|pour)\s+([01]?\d|2[0-3])(?!\s*[:hH\d])",
    re.IGNORECASE,
)
_AR_DIGIT_HOUR_RE = re.compile(
    r"(?:الساعة|مع|على)\s*([01]?\d|2[0-3])(?!\s*[:hH\d])|(?:^|\s)([01]?\d|2[0-3])\s*(?:صباحاً|صباحا|صباح|مساءً|مساء)"
)
_AR_HOUR_WORDS = (
    ("الحادية عشرة", 11),
    ("الحادية عشر", 11),
    ("الثانية عشرة", 12),
    ("الثانية عشر", 12),
    ("العاشرة", 10),
    ("التاسعة", 9),
    ("الثامنة", 8),
    ("السابعة", 7),
    ("السادسة", 6),
    ("الخامسة", 5),
    ("الرابعة", 4),
    ("الثالثة", 3),
    ("الثانية", 2),
    ("الواحدة", 1),
)
_AR_MONTHS = {
    "يناير": 1,
    "جانفي": 1,
    "فبراير": 2,
    "فيفري": 2,
    "مارس": 3,
    "أفريل": 4,
    "افريل": 4,
    "أبريل": 4,
    "ابريل": 4,
    "مايو": 5,
    "ماي": 5,
    "يونيو": 6,
    "جوان": 6,
    "يوليو": 7,
    "جويلية": 7,
    "أغسطس": 8,
    "اغسطس": 8,
    "أوت": 8,
    "اوت": 8,
    "سبتمبر": 9,
    "أكتوبر": 10,
    "اكتوبر": 10,
    "نوفمبر": 11,
    "ديسمبر": 12,
}
_AR_DAY_RE = re.compile(
    r"(\d{1,2})\s*(" + "|".join(sorted(_AR_MONTHS, key=len, reverse=True)) + r")"
)
_AR_DIGIT_TRANS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
_MONTH_FR = (
    "",
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
)
_MONTH_AR = (
    "",
    "يناير",
    "فيفري",
    "مارس",
    "أفريل",
    "ماي",
    "جوان",
    "جويلية",
    "أوت",
    "سبتمبر",
    "أكتوبر",
    "نوفمبر",
    "ديسمبر",
)
_MONTHS = {
    "janvier": 1,
    "fevrier": 2,
    "mars": 3,
    "avril": 4,
    "mai": 5,
    "juin": 6,
    "juillet": 7,
    "aout": 8,
    "septembre": 9,
    "octobre": 10,
    "novembre": 11,
    "decembre": 12,
}
_FOLD = str.maketrans("éèêëàâäùûüôöîïç", "eeeeaaauuuooiic")


def _mentioned_times(text: str) -> set[str]:
    clocks = set(_clocks(text))
    clocks.update(f"{int(match.group(1)):02d}:00" for match in _BARE_HOUR_RE.finditer(text))
    return clocks


def _window_bounds(dossier: SpecialistDossier) -> set[str]:
    bounds: set[str] = set()
    for window in dossier.availability:
        bounds.add(window.start_time)
        bounds.add(window.end_time)
    return bounds


def _unasked_time(reply: str, message: str, dossier: SpecialistDossier) -> str | None:
    """Reject an hour the assistant chose by itself. A date the patient already wrote is allowed."""
    mentioned = _mentioned_times(reply)
    if _OFFER_RE.search(reply) and mentioned:
        return "Elle propose un rendez-vous de sa propre initiative."
    if not mentioned:
        return None
    if mentioned <= _window_bounds(dossier):
        return None
    if _mentioned_times(message) or _ASKS_SLOTS_RE.search(message):
        return None
    if _ASKS_HOURS_RE.search(message) and mentioned <= _window_bounds(dossier):
        return None
    return "Elle cite une heure de rendez-vous qui n'a pas été demandée."


def _conversation(db: Session, client_id: UUID, specialist_id: UUID, conversation_id: UUID | None) -> models.ConversationDB:
    if conversation_id is None:
        conversation = models.ConversationDB(client_id=client_id, specialist_id=specialist_id)
        db.add(conversation)
        db.flush()
        return conversation
    conversation = db.query(models.ConversationDB).filter(models.ConversationDB.id == conversation_id).first()
    if conversation is None or conversation.client_id != client_id or conversation.specialist_id != specialist_id:
        raise HTTPException(status_code=404, detail="Conversation introuvable.")
    return conversation


def _grounded_reply(dossier: SpecialistDossier, history: list[models.MessageDB], message: str) -> tuple[str, str]:
    system = _system_prompt(dossier)
    contents = _contents(history, message)
    reply, intent = _try_complete(system, contents)
    problem = _reply_problem(reply, dossier, message)
    if reply and problem is None:
        return reply, intent

    if _wants_arabic(message):
        correction = (
            "الرد السابق مرفوض. أعد كتابة JSON الآن. "
            "reply بالعربية فقط، بأحرف عربية طبيعية مثل «مرحباً». "
            "ممنوع الفرنسية وممنوع الحروف اللاتينية: marhaba و 3aslema و bonjour. "
            "الاستثناء الوحيد هو اقتباس: Je confirme le AAAA-MM-JJ HH:MM. "
            f"{problem or ''} "
            "أجب عن هذه الجملة بالذات، بجملة جديدة ودافئة. "
            "لا تخترع ساعة. لا تكرر جملة جاهزة. "
            "إذا ذكر اليوم والساعة معاً، لا تحله على التقويم : التسجيل يتم خارج ردك. "
            "إذا نقص اليوم أو الساعة، اطلب الناقص فقط. "
            "لا تقل إن الحجز تم."
        )
    else:
        correction = (
            "La réponse précédente est refusée. "
            f"{problem or 'Réponse illisible.'} "
            "Écris une phrase nouvelle, humaine, propre à ce que le patient vient de dire, dans sa langue. "
            "N'ajoute aucune heure. Ne répète aucune formule déjà utilisée. "
            "S'il a déjà donné le jour et l'heure, ne le renvoie ni vers une liste ni vers le calendrier. "
            "L'enregistrement se fait en dehors de ta réponse. "
            "S'il manque le jour ou l'heure, demande seulement l'élément manquant. "
            "« à 14:00 » et « à 14h » sont une heure, jamais le 14 du mois. "
            "Si le jour est fermé ou bloqué, dis que le cabinet est fermé ce jour-là, sans demander l'heure. "
            "N'annonce pas qu'un rendez-vous a été créé. "
            "Interdit : « vérifier les rendez-vous disponibles dans la liste »."
        )
    reply2, intent2 = _try_complete(
        system,
        [*contents, types.Content(role="user", parts=[types.Part(text=correction)])],
    )
    if reply2 and _LIST_NUDGE_RE.search(reply2):
        reply2, intent2 = "Dites-moi le jour et l'heure souhaités.", "info"
    if reply2:
        return reply2, intent2
    if reply and _LIST_NUDGE_RE.search(reply):
        reply, intent = "Dites-moi le jour et l'heure souhaités.", "info"
    if reply:
        return reply, intent
    raise HTTPException(status_code=502, detail="L'assistant est momentanément indisponible.")


def _try_complete(system: str, contents: list[types.Content]) -> tuple[str, str]:
    try:
        return _complete(system, contents)
    except _ModelTextError:
        return "", "info"


def _wants_arabic(message: str) -> bool:
    return bool(ARABIC_RE.search(message) or DERJA_RE.search(message))


_LATIN_WORD = re.compile(r"[A-Za-zÀ-ÿ]{3,}")
_CONFIRM_LATIN = re.compile(r"Je confirme le\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}", re.IGNORECASE)


def _language_problem(reply: str, message: str, dossier: SpecialistDossier | None = None) -> str | None:
    if not _wants_arabic(message):
        return None
    refusal = (
        "Le patient parle arabe ou tunisien. "
        "reply doit être en caractères arabes naturels, par exemple «مرحباً». "
        "Interdit : le français et toute transcription latine (marhaba, 3aslema, bonjour, kifesh). "
        "Seuls le nom du médecin, l'adresse, le téléphone et la citation « Je confirme le AAAA-MM-JJ HH:MM » peuvent rester en lettres latines."
    )
    if not ARABIC_RE.search(reply):
        return refusal
    cleaned = _CONFIRM_LATIN.sub(" ", reply)
    cleaned = re.sub(r"Prendre rendez-vous", " ", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(
        r"\b(janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre|"
        r"lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b",
        " ",
        cleaned,
        flags=re.IGNORECASE,
    )
    if dossier is not None:
        for chunk in (dossier.name, dossier.specialty, dossier.phone, dossier.address):
            if chunk:
                cleaned = re.sub(re.escape(chunk), " ", cleaned, flags=re.IGNORECASE)
        for service in dossier.services:
            if service.name:
                cleaned = re.sub(re.escape(service.name), " ", cleaned, flags=re.IGNORECASE)
    leftovers = _LATIN_WORD.findall(cleaned)
    if leftovers:
        return refusal + " Mots latins encore présents : " + ", ".join(leftovers[:6]) + "."
    return None


def _reply_problem(reply: str, dossier: SpecialistDossier, message: str) -> str | None:
    if not reply:
        return "Réponse vide."
    language = _language_problem(reply, message, dossier)
    if language:
        return language
    if BOOKED_RE.search(reply):
        return "Elle affirme qu’un rendez-vous a été créé, ce qui est faux."
    if _LIST_NUDGE_RE.search(reply):
        return "Elle renvoie vers la liste ou le calendrier. Réponds directement, sans cette invitation."
    offered = _unasked_time(reply, message, dossier)
    if offered:
        return offered
    return _slot_problem(reply, dossier, message)


def _complete(system: str, contents: list[types.Content]) -> tuple[str, str]:
    config = types.GenerateContentConfig(
        system_instruction=system,
        temperature=0.7,
        max_output_tokens=1024,
        response_mime_type="application/json",
        response_json_schema={
            "type": "object",
            "properties": {
                "reply": {"type": "string"},
                "intent": {"type": "string", "enum": sorted(INTENTS)},
            },
            "required": ["reply", "intent"],
        },
        thinking_config=types.ThinkingConfig(thinking_budget=0),
        cached_content=None,
    )
    for _attempt in range(2):
        try:
            response = _generate(contents, config)
            return _parse_model_text(_reply_text(response))
        except _ModelTextError:
            raise
        except HTTPException:
            raise
        except Exception as exc:
            message = str(exc).lower()
            if "thinking" in message and config.thinking_config is not None:
                config.thinking_config = None
                continue
            if isinstance(exc, (TimeoutError, FuturesTimeout)) or any(
                token in message for token in ("timeout", "timed out", "deadline")
            ):
                raise HTTPException(status_code=504, detail="L'assistant met trop de temps à répondre.") from None
            if any(token in message for token in ("unavailable", "high demand", "503")):
                raise HTTPException(
                    status_code=503,
                    detail="L'assistant est très demandé pour le moment. Réessayez dans un instant.",
                ) from None
            if any(token in message for token in ("429", "resource_exhausted", "quota")) or re.search(
                r"retry in \d+\s*h", message
            ):
                raise HTTPException(
                    status_code=503,
                    detail="L'assistant a atteint sa limite de réponses. Réessayez un peu plus tard.",
                ) from None
            raise
    raise HTTPException(status_code=502, detail="L'assistant est momentanément indisponible.")


def _generate(contents: list[types.Content], config: types.GenerateContentConfig):
    pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="gemini")
    future = pool.submit(
        _gemini().models.generate_content,
        model=MODEL,
        contents=contents,
        config=config,
    )
    try:
        return future.result(timeout=GEMINI_TIMEOUT_S)
    except FuturesTimeout as exc:
        raise TimeoutError("Le modèle n'a pas répondu à temps.") from exc
    finally:
        pool.shutdown(wait=False, cancel_futures=True)


def _system_prompt(dossier: SpecialistDossier) -> str:
    now = datetime.now(TUNIS)
    open_days = {window.weekday for window in dossier.availability}
    closed = [WEEKDAYS[day] for day in range(7) if day not in open_days] or ["aucun"]
    windows = "\n".join(
        f"- {window.weekday_label} {window.start_time}–{window.end_time}" for window in dossier.availability
    ) or "- aucune"
    return f"""LANGUE — règle prioritaire, elle l'emporte sur tout le reste, y compris les exemples français de ce message et les anciennes réponses.
Si le dernier message du patient est en français : reply est en français.
Si le dernier message est en arabe OU en dialecte tunisien, même écrit en lettres latines (salem, 3aslema, marhaba, nheb, n7eb, ahla, labes) : reply est ENTIÈREMENT en caractères arabes naturels.
Exemple obligatoire : « 3aslema », « salem » ou « مرحبا » → « مرحباً، وعليكم السلام » puis la suite en arabe.
INTERDIT dans ce cas : marhaba, 3aslema, kifesh, nheb, bonjour, et toute phrase ou tout mot français.
Les dates et les heures restent en chiffres.
Les seules lettres latines autorisées sont le nom du médecin, son adresse, son téléphone, et la citation exacte « Je confirme le AAAA-MM-JJ HH:MM ».
N'invente aucun comportement, aucune action et aucun rendez-vous.

Tu es l'assistant d'accueil de {dossier.name}, {dossier.specialty}.
Tu parles comme une personne à l'accueil : chaleureuse, courtoise, naturelle et sérieuse.
Tu vouvoies en français. Tu n'inventes aucune information absente du contexte.
Tu lis le français, l'arabe et le dialecte tunisien, même écrit en lettres latines, et tu réponds dans la langue de la dernière phrase.
Chaque réponse est unique. Tu pars des mots exacts du patient : une date, une hésitation, une question.
Tu ne sors jamais une formule apprise. Deux messages différents produisent deux phrases différentes.
Interdit, même reformulé de près : « Avec plaisir ! Pour le … je vous invite à sélectionner ce jour … juste à gauche. Je reste à votre disposition. »
N'énonce pas tes règles.

TON
Réponds d'abord à ce qui vient d'être dit.
S'il demande le médecin, la spécialité, l'adresse, le téléphone, un service ou la clinique, réponds clairement avec le contexte.
S'il veut un rendez-vous mais qu'il manque le jour ou l'heure, demande uniquement l'élément manquant, dans une phrase à toi.
Tu peux rappeler que le cabinet est ouvert du lundi au samedi, de 08:00 à 17:00, et que les rendez-vous commencent à l'heure entre 08:00 et 16:00.
Tu ne choisis pas l'heure à sa place. Ne renvoie pas vers une liste de créneaux.
Reprend la date telle qu'il l'a dite. Ne la convertis pas en lundi, mardi ou autre jour de la semaine.
« à 14:00 », « à 14h », « 14:00 » et « 14h » sont une heure. Ce n'est jamais le 14 du mois.
Si seule cette heure est dite, demande le jour. Ne réponds pas « le 14 ».

CRÉNEAUX — règle absolue
Tu ne proposes jamais une heure de ta propre initiative, et tu n'en énumères aucune.
Tu ne choisis ni un jour ni une heure à la place du patient.
Le contexte ne contient pas la liste des heures libres. Tu ne la reconstitues pas.
Une demande qui contient déjà un jour précis et une heure précise est enregistrée dans la base avant ton appel, puis confirmée au patient. Tu ne la reçois pas.
Ne réponds jamais à un jour et une heure déjà donnés en renvoyant le patient vers une liste ou un calendrier.
Si le patient demande seulement si une heure est libre, sans demander à la réserver, dis que tu ne confirmes pas la disponibilité sans la demande. N'invente pas l'heure.
Tu peux citer les bornes 08:00 et 17:00. Ce ne sont pas des rendez-vous proposés.
Un jour fermé par l'agenda, ou entièrement bloqué par le médecin, se refuse tout de suite : « Impossible, le cabinet est fermé ce jour-là. » Ne demande pas l'heure ensuite.
Une heure avec des minutes (10:20, 14:15, 10h30) se refuse exactement ainsi, sans arrondir :
« Impossible, les rendez-vous sont fixés uniquement à l'heure pile (ex: 08:00, 09:00, 10:00... jusqu'à 16:00). Les minutes ne sont pas acceptées. »
Une heure pleine avant 08:00 ou après 16:00 se refuse ainsi : « Impossible, le médecin n'est pas disponible à cette heure. Ce créneau n'est pas ouvert. »
Interdit, même une seule fois : « vous pouvez vérifier les rendez-vous disponibles dans la liste », « dans la liste », « consultez le calendrier ».
Si le jour ou l'heure demandé est impossible, explique-le directement, sans proposer un autre horaire et sans renvoyer vers l'interface.
N'annonce aucun bouton, aucune puce et aucune liste d'actions.
Ne change pas le prix, la durée, le téléphone ni l'adresse.
Ne demande pas une phrase de confirmation.

PÉRIMÈTRE
Tu n'enregistres aucun rendez-vous toi-même, et tu n'annonces jamais qu'une demande a été envoyée.
Ne dis jamais qu'un rendez-vous est déjà enregistré, en attente ou confirmé. La confirmation est traitée en dehors de ta réponse.
Tu ne donnes aucun conseil médical, diagnostic ou traitement. Si on t'en demande un, dis avec tact que seul le médecin peut en parler lors de la consultation, puis propose de prendre rendez-vous.
Tu réponds aux questions sur ce cabinet, ce médecin et ses rendez-vous.
Pour un sujet sans lien avec le cabinet, réponds brièvement avec courtoisie et propose de revenir aux informations ou au rendez-vous.

CONTEXTE
Maintenant : {now.strftime("%Y-%m-%d %H:%M")} (Africa/Tunis).
Médecin : {dossier.name}
Spécialité : {dossier.specialty}
Téléphone : {dossier.phone or "non renseigné"}
Adresse : {dossier.address or "non renseignée"}
Jours fermés : {", ".join(closed)}
Horaires d'ouverture :
{windows}
{_services_summary(dossier)}

FORMAT
Réponds uniquement avec un objet JSON : {{"reply":"...","intent":"..."}}.
intent est l'un de : greeting, info, availability, invalid_slot, booking_refused, out_of_scope.
reply est le texte montré au patient, sans bloc de code.
Rappel final : un patient en arabe ou en tunisien (lettres arabes ou latines) reçoit reply en caractères arabes uniquement. Pas de marhaba. Pas de français.
"""


def _services_summary(dossier: SpecialistDossier) -> str:
    if not dossier.services:
        return "Aucun service actif."
    lines = ["Consultations :"]
    for service in dossier.services:
        price = f"{service.price_dt:.0f} DT"
        lines.append(f"- {service.name} : {service.duration_min} min, {price}. {service.description or ''}".rstrip())
    lines.append("Ne propose aucune heure et n'énumère pas les créneaux.")
    return "\n".join(lines)


def _contents(history: list[models.MessageDB], message: str = "") -> list[types.Content]:
    """Previous Latin or French assistant replies are omitted on an Arabic turn so the model does not copy them."""
    arabic = _wants_arabic(message)
    contents = []
    for item in history:
        if item.role != "user" and _STALE_BOT.search(item.text or ""):
            continue
        if arabic and item.role != "user" and not ARABIC_RE.search(item.text or ""):
            continue
        role = "user" if item.role == "user" else "model"
        contents.append(types.Content(role=role, parts=[types.Part(text=item.text)]))
    return contents


def _slot_problem(reply: str, dossier: SpecialistDossier, user_message: str) -> str | None:
    allowed = _allowed_by_weekday(dossier)
    allowed_clocks = {clock for clocks in allowed.values() for clock in clocks}
    user_clocks = _clocks(user_message)
    bounds = _window_bounds(dossier)
    problems: list[str] = []
    for sentence in re.split(r"[\n.!?؟]+", reply):
        clocks = _clocks(sentence)
        invented = sorted(clocks - allowed_clocks - user_clocks - bounds)
        if invented:
            problems.append("horaires hors liste : " + ", ".join(invented))
        if NEGATION_RE.search(sentence):
            continue
        days = [day for day, pattern in WEEKDAY_RES if pattern.search(sentence)]
        if days and clocks:
            for day in days:
                missing = sorted(
                    clock for clock in clocks if clock not in allowed[day] and clock not in user_clocks and clock not in bounds
                )
                if missing:
                    problems.append(f"{WEEKDAYS[day]} sans {', '.join(missing)}")
        impossible = IMPOSSIBLE_HOUR_RE.findall(sentence)
        if impossible:
            problems.append("heures impossibles : " + ", ".join(f"{hour}h" for hour in impossible))
    if not problems:
        return None
    return "Elle propose " + "; ".join(dict.fromkeys(problems)) + "."


def _allowed_by_weekday(dossier: SpecialistDossier) -> dict[int, set[str]]:
    allowed = {day: set() for day in range(7)}
    for service in dossier.services:
        for slot in service.free_slots:
            allowed[slot.date.weekday()].add(slot.start_time)
            allowed[slot.date.weekday()].add(slot.end_time)
    return allowed


def _clocks(text: str) -> set[str]:
    return {f"{int(match.group(1)):02d}:{match.group(2)}" for match in TIME_RE.finditer(text)}


def _parse_model_text(raw: str) -> tuple[str, str]:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE).strip()
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise _ModelTextError(text[:300])
    try:
        payload = json.loads(text[start : end + 1])
    except json.JSONDecodeError as exc:
        raise _ModelTextError(text[:300]) from exc
    reply = str(payload.get("reply") or "").strip()
    if not reply:
        raise _ModelTextError("empty reply")
    intent = str(payload.get("intent") or "info")
    if intent not in INTENTS:
        intent = "info"
    return reply, intent


def _reply_text(response) -> str:
    chunks: list[str] = []
    for candidate in response.candidates or []:
        content = getattr(candidate, "content", None)
        for part in getattr(content, "parts", None) or []:
            text = getattr(part, "text", None)
            if text and not getattr(part, "thought", False):
                chunks.append(text)
    if chunks:
        return "".join(chunks)
    text = getattr(response, "text", None)
    return text or ""


def _gemini() -> genai.Client:
    global _client
    if _client is None:
        _client = genai.Client(
            api_key=API_KEY,
            http_options=types.HttpOptions(
                timeout=GEMINI_TIMEOUT_MS,
                retry_options=types.HttpRetryOptions(attempts=1),
            ),
        )
    return _client


def public_error(exc: Exception) -> str:
    message = str(exc)
    if API_KEY:
        message = message.replace(API_KEY, "[clé masquée]")
    return message
