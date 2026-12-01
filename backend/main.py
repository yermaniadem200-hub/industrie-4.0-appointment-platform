from contextlib import asynccontextmanager
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo
from typing import Annotated, List, Optional
from uuid import UUID

import httpx
import os
from fastapi import Body, Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, case, func, or_, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, contains_eager, joinedload, selectinload
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.requests import ClientDisconnect
from uvicorn.protocols.utils import ClientDisconnected

from database import Base, engine, get_db
import chat_reply
import models

SUPABASE_URL = (os.getenv("SUPABASE_URL") or "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY") or os.getenv("SUPABASE_PUBLISHABLE_KEY") or ""

CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173,http://localhost:8080,http://localhost:4173",
    ).split(",")
    if origin.strip()
]


def ensure_notifications_access() -> None:
    statements = [
        "alter table public.notifications enable row level security",
        """
        do $$
        begin
          if not exists (
            select 1 from pg_policies
            where schemaname = 'public' and tablename = 'notifications' and policyname = 'notifications_select_own'
          ) then
            create policy notifications_select_own on public.notifications
              for select to authenticated using (user_id = (select auth.uid()));
          end if;
          if not exists (
            select 1 from pg_policies
            where schemaname = 'public' and tablename = 'notifications' and policyname = 'notifications_update_own'
          ) then
            create policy notifications_update_own on public.notifications
              for update to authenticated using (user_id = (select auth.uid()))
              with check (user_id = (select auth.uid()));
          end if;
          if not exists (
            select 1 from pg_policies
            where schemaname = 'public' and tablename = 'notifications' and policyname = 'notifications_delete_own'
          ) then
            create policy notifications_delete_own on public.notifications
              for delete to authenticated using (user_id = (select auth.uid()));
          end if;
        end $$
        """,
        "grant select, update, delete on public.notifications to authenticated",
        "grant usage, select on sequence public.notifications_id_seq to authenticated",
        "alter table public.notifications replica identity full",
        "alter table public.appointments replica identity full",
        """
        do $$
        begin
          if not exists (
            select 1 from pg_publication_tables
            where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
          ) then
            alter publication supabase_realtime add table public.notifications;
          end if;
        exception
          when undefined_object then
            null;
        end $$
        """,
        "notify pgrst, 'reload schema'",
    ]
    with engine.begin() as connection:
        for statement in statements:
            connection.execute(text(statement))


def ensure_archived_status() -> None:
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        connection.execute(text("ALTER TYPE public.appointment_status ADD VALUE IF NOT EXISTS 'archived'"))


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    try:
        ensure_notifications_access()
    except Exception as exc:
        print(f"[notifications] warning: {exc}")
    try:
        ensure_archived_status()
    except Exception as exc:
        print(f"[appointments] warning: {exc}")
    try:
        from seed import seed_all

        seed_all()
    except Exception as exc:
        print(f"[seed] warning: {exc}")
    yield


app = FastAPI(
    title="e-Health Appointment API",
    version="1.2.0",
    docs_url="/docs",
    openapi_url="/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=(
        r"https?://(.*\.)?(localhost|lovableproject\.com|lovable\.app"
        r"|ngrok-free\.app|ngrok-free\.dev|ngrok\.app|ngrok\.io|loca\.lt)(:\d+)?"
    ),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-Requested-With"],
    expose_headers=["Content-Type"],
)


def _error_payload(message: str, extra: dict | None = None) -> dict:
    payload = {"message": message, "error": message}
    if extra:
        payload.update(extra)
    return payload


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(_: Request, exc: StarletteHTTPException):
    detail = exc.detail
    message = detail if isinstance(detail, str) else "Une erreur est survenue."
    extra = {"detail": detail} if not isinstance(detail, str) else None
    return JSONResponse(status_code=exc.status_code, content=_error_payload(message, extra))


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_: Request, exc: RequestValidationError):
    fields: dict[str, str] = {}
    for error in exc.errors():
        loc = ".".join(str(part) for part in error.get("loc", []) if part != "body")
        fields[loc or "body"] = error.get("msg", "Champ invalide")
    return JSONResponse(
        status_code=422,
        content=_error_payload("Certains champs sont invalides.", {"errors": fields, "fields": fields}),
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(_: Request, exc: Exception):
    if isinstance(exc, (ClientDisconnect, ClientDisconnected)):
        return JSONResponse(status_code=499, content=_error_payload("Connexion interrompue."))
    print(f"[unhandled] {type(exc).__name__}: {exc}")
    return JSONResponse(status_code=500, content=_error_payload("Une erreur interne est survenue."))


class Specialist(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    user_id: UUID
    name: str
    full_name: str
    phone: str = ""
    specialty: str = ""
    address: str = ""
    clinic_address: str = ""
    photo_url: Optional[str] = None
    fee_dt: float = 0
    services: List[dict] = Field(default_factory=list)


class TimePeriod(BaseModel):
    start_time: str = Field(pattern=r"^\d{2}:\d{2}$")
    end_time: str = Field(pattern=r"^\d{2}:\d{2}$")


class AvailabilityDay(BaseModel):
    day_of_week: int = Field(ge=0, le=6)
    enabled: bool
    periods: List[TimePeriod] = Field(default_factory=list)


class AvailabilityResponse(BaseModel):
    professional_id: UUID
    days: List[AvailabilityDay]
    slot_duration: int = Field(default=30, gt=0)


class UnavailabilityResponse(BaseModel):
    closed_dates: List[str]
    unavailable_hours: dict[str, List[str]]


class ServicePayload(BaseModel):
    name: str = Field(min_length=1)
    duration_min: int = Field(default=30, gt=0)
    price_dt: float = Field(default=0, ge=0)
    description: Optional[str] = None
    active: bool = True


class TimeOffPayload(BaseModel):
    start_date: date
    end_date: date
    reason: Optional[str] = None


class BlockedSlotCreate(BaseModel):
    date: date
    all_day: bool = False
    start_time: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    end_time: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    reason: Optional[str] = Field(default=None, max_length=200)


class AvailabilityUpdate(BaseModel):
    days: List[AvailabilityDay]
    slot_duration: int = Field(default=30, gt=0)
    breaks: List[dict] = Field(default_factory=list)


class AppointmentCreate(BaseModel):
    professional_id: UUID
    client_name: str = Field(min_length=1)
    client_phone: str = ""
    client_email: str = ""
    service_id: Optional[int] = None
    date: date
    start_time: str = Field(pattern=r"^\d{2}:\d{2}$")


class AppointmentReschedule(BaseModel):
    proposed_date: date
    proposed_start_time: str = Field(pattern=r"^\d{2}:\d{2}$")
    message: Optional[str] = Field(default=None, max_length=500)


class AppointmentNote(BaseModel):
    message: Optional[str] = Field(default=None, max_length=500)


class AppointmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    professional_id: UUID
    client_id: Optional[UUID] = None
    client_name: str
    client_phone: str
    client_email: str
    professional_name: str
    service_id: Optional[int] = None
    service_name: Optional[str] = None
    date: date
    start_time: str
    end_time: str
    status: str
    proposed_date: Optional[date] = None
    proposed_start_time: Optional[str] = None
    specialist_message: Optional[str] = None


class CurrentUser(BaseModel):
    id: UUID
    email: str
    role: str
    name: Optional[str] = None
    phone: str = ""
    specialty: Optional[str] = None
    clinic_address: Optional[str] = None
    profile_completed: bool = False


TUNIS = ZoneInfo("Africa/Tunis")


def _hhmm(value) -> str:
    if isinstance(value, str):
        return value[:5]
    return value.strftime("%H:%M")


def _slot(day: date, hhmm: str, minutes: int = 30) -> tuple[datetime, datetime]:
    start = datetime.combine(day, _parse_time(hhmm), tzinfo=TUNIS)
    return start, start + timedelta(minutes=minutes)


def _parse_time(value: str) -> time:
    try:
        return datetime.strptime(value, "%H:%M").time()
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Time must use HH:MM format") from exc


def _require_hourly_slot(value: str) -> time:
    parsed = _parse_time(value)
    if parsed.minute != 0 or parsed.second != 0 or not (8 <= parsed.hour <= 16):
        raise HTTPException(
            status_code=422,
            detail="Choisissez un créneau horaire entre 08:00 et 16:00. La clinique ferme à 17:00.",
        )
    return parsed


def _appointment_response(item: models.AppointmentDB) -> AppointmentResponse:
    return AppointmentResponse(
        id=item.id,
        professional_id=item.professional_id,
        client_id=item.client_id,
        client_name=item.client_name,
        client_phone=item.client_phone,
        client_email=item.client_email,
        professional_name=item.professional_name,
        service_id=item.service_id,
        service_name=item.service_name,
        date=item.date,
        start_time=item.start_time,
        end_time=item.end_time,
        status=item.status,
        proposed_date=item.proposed_date,
        proposed_start_time=item.proposed_start_time,
        specialist_message=item.specialist_note,
    )


def _specialist_response(item: models.SpecialistDB, services: list[dict] | None = None) -> Specialist:
    return Specialist(
        id=item.id,
        user_id=item.id,
        name=item.name,
        full_name=item.name,
        phone=item.phone or "",
        specialty=item.specialty or "",
        address=item.address or "",
        clinic_address=item.address or "",
        photo_url=None,
        fee_dt=0,
        services=services or [],
    )


def _professionals_query(db: Session):
    featured = case((models.ProfileDB.full_name.ilike("%Test Professional%"), 0), else_=1)
    return (
        db.query(models.SpecialistDB)
        .join(models.ProfileDB, models.ProfileDB.id == models.SpecialistDB.id)
        .options(
            contains_eager(models.SpecialistDB.profile),
            selectinload(models.SpecialistDB.specialty_links).joinedload(models.SpecialistSpecialtyDB.specialty),
        )
        .order_by(featured, models.ProfileDB.full_name)
    )


def get_optional_user(
    authorization: Annotated[Optional[str], Header()] = None,
) -> Optional[CurrentUser]:
    if not authorization or not authorization.lower().startswith("bearer ") or not SUPABASE_URL:
        return None
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        return None
    try:
        response = httpx.get(
            f"{SUPABASE_URL}/auth/v1/user",
            headers={
                "Authorization": f"Bearer {token}",
                "apikey": SUPABASE_ANON_KEY or token,
            },
            timeout=10,
        )
        if response.status_code != 200:
            return None
        payload = response.json()
        metadata = payload.get("user_metadata") or {}
        role_raw = str(metadata.get("role") or "client").lower()
        role = "professional" if role_raw in {"professional", "doctor", "pro"} else "client"
        name = metadata.get("full_name") or metadata.get("name")
        return CurrentUser(
            id=UUID(payload["id"]),
            email=(payload.get("email") or "").lower(),
            role=role,
            name=name,
            phone=str(metadata.get("phone") or ""),
            specialty=metadata.get("specialty"),
            clinic_address=metadata.get("clinic_address"),
            profile_completed=bool(metadata.get("profile_completed")),
        )
    except Exception:
        return None


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/auth/me")
def auth_me(user: Optional[CurrentUser] = Depends(get_optional_user)):
    if not user:
        raise HTTPException(status_code=401, detail="Session expirée, veuillez vous reconnecter.")
    return {
        "id": str(user.id),
        "email": user.email,
        "role": user.role,
        "name": user.name,
        "phone": user.phone,
        "specialty": user.specialty,
        "clinic_address": user.clinic_address,
        "profile_completed": user.profile_completed or bool(user.name),
        "sms_notifications": True,
        "email_notifications": True,
    }


@app.get("/api/professionals", response_model=List[Specialist])
def get_professionals(
    q: Optional[str] = None,
    specialty: Optional[str] = None,
    city: Optional[str] = None,
    db: Session = Depends(get_db),
):
    rows = _professionals_query(db).all()
    needle = (q or "").strip().lower()
    specialty_needle = (specialty or "").strip().lower()
    city_needle = (city or "").strip().lower()

    def matches(item: models.SpecialistDB) -> bool:
        blob = f"{item.name} {item.specialty} {item.address}".lower()
        if needle and needle not in blob:
            return False
        if specialty_needle and specialty_needle not in item.specialty.lower():
            return False
        if city_needle and city_needle not in item.address.lower():
            return False
        return True

    return [_specialist_response(item) for item in rows if matches(item)]


@app.get("/api/professionals/{id}", response_model=Specialist)
def get_professional(id: UUID, db: Session = Depends(get_db)):
    item = db.query(models.SpecialistDB).filter(models.SpecialistDB.id == id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Professional not found")
    services = [
        {
            "id": str(service.id),
            "name": service.name,
            "duration_min": service.duration_min,
            "price_dt": float(service.price_dt),
            "description": service.description,
            "active": service.active,
        }
        for service in db.query(models.ServiceDB).filter(models.ServiceDB.professional_id == id).all()
    ]
    return _specialist_response(item, services)


@app.get("/api/professionals/{id}/availability", response_model=AvailabilityResponse)
def get_availability(
    id: UUID,
    start: date = Query(...),
    end: date = Query(...),
    db: Session = Depends(get_db),
):
    if end < start:
        raise HTTPException(status_code=422, detail="end must be on or after start")
    if not db.query(models.SpecialistDB).filter(models.SpecialistDB.id == id).first():
        raise HTTPException(status_code=404, detail="Professional not found")
    rules = db.query(models.AvailabilityRuleDB).filter(
        models.AvailabilityRuleDB.professional_id == id,
    ).all()
    grouped = {day: [] for day in range(7)}
    duration = 30
    for rule in rules:
        grouped[rule.day_of_week].append(TimePeriod(start_time=_hhmm(rule.start_time), end_time=_hhmm(rule.end_time)))
        duration = rule.slot_duration
    return AvailabilityResponse(
        professional_id=id,
        days=[AvailabilityDay(day_of_week=day, enabled=bool(periods), periods=periods) for day, periods in grouped.items()],
        slot_duration=duration,
    )


BOOKING_HOURS = tuple(range(8, 17))
BOOKING_MINUTES = 30
HELD_STATUSES = ("pending", "confirmed", "reschedule_proposed")


def _overlaps(start: datetime, end: datetime, other_start: datetime, other_end: datetime) -> bool:
    return start < other_end and end > other_start


def _windows_for(rules: list[models.AvailabilityRuleDB], day: date) -> list[tuple[time, time]]:
    windows = []
    for rule in rules:
        if rule.day_of_week != day.weekday():
            continue
        if rule.effective_from and day < rule.effective_from:
            continue
        if rule.effective_until and day > rule.effective_until:
            continue
        windows.append((rule.start_time, rule.end_time))
    return windows


def _day_fully_closed(exceptions: list[models.AvailabilityExceptionDB], day: date) -> bool:
    return any(
        item.exception_date == day and (item.start_time is None or item.end_time is None)
        for item in exceptions
    )


def _slot_inside_windows(start_at: datetime, end_at: datetime, windows: list[tuple[time, time]]) -> bool:
    start_clock = time(start_at.astimezone(TUNIS).hour, start_at.astimezone(TUNIS).minute)
    end_clock = time(end_at.astimezone(TUNIS).hour, end_at.astimezone(TUNIS).minute)
    return any(start_clock >= begin and end_clock <= finish for begin, finish in windows)


def _exception_covers(exceptions: list[models.AvailabilityExceptionDB], start_at: datetime, end_at: datetime) -> bool:
    day = start_at.astimezone(TUNIS).date()
    for item in exceptions:
        if item.exception_date != day or item.start_time is None or item.end_time is None:
            continue
        block_start = datetime.combine(day, item.start_time, tzinfo=TUNIS)
        block_end = datetime.combine(day, item.end_time, tzinfo=TUNIS)
        if _overlaps(start_at, end_at, block_start, block_end):
            return True
    return False


def _collect_unavailability(db: Session, specialist_id: UUID, start: date, end: date) -> UnavailabilityResponse:
    if (end - start).days > 92:
        raise HTTPException(status_code=422, detail="La période demandée est trop longue.")
    opening = datetime.combine(start, time.min, tzinfo=TUNIS)
    horizon = datetime.combine(end + timedelta(days=1), time.min, tzinfo=TUNIS)
    blocked = [
        (models._as_tunis(row.start_time), models._as_tunis(row.end_time))
        for row in db.query(models.BlockedSlotDB)
        .filter(
            models.BlockedSlotDB.doctor_id == specialist_id,
            models.BlockedSlotDB.start_time < horizon,
            models.BlockedSlotDB.end_time > opening,
        )
        .all()
    ]
    busy: list[tuple[datetime, datetime]] = []
    appointments = (
        db.query(models.AppointmentDB)
        .filter(
            models.AppointmentDB.specialist_id == specialist_id,
            models.AppointmentDB.status.in_(HELD_STATUSES),
            or_(
                and_(models.AppointmentDB.starts_at < horizon, models.AppointmentDB.ends_at > opening),
                and_(
                    models.AppointmentDB.proposed_starts_at.is_not(None),
                    models.AppointmentDB.proposed_ends_at.is_not(None),
                    models.AppointmentDB.proposed_starts_at < horizon,
                    models.AppointmentDB.proposed_ends_at > opening,
                ),
            ),
        )
        .all()
    )
    for row in appointments:
        busy.append((models._as_tunis(row.starts_at), models._as_tunis(row.ends_at)))
        if row.proposed_starts_at is not None and row.proposed_ends_at is not None:
            busy.append((models._as_tunis(row.proposed_starts_at), models._as_tunis(row.proposed_ends_at)))

    rules = db.query(models.AvailabilityRuleDB).filter(
        models.AvailabilityRuleDB.professional_id == specialist_id
    ).all()
    exceptions = db.query(models.AvailabilityExceptionDB).filter(
        models.AvailabilityExceptionDB.professional_id == specialist_id
    ).all()
    closed_dates: list[str] = []
    unavailable_hours: dict[str, list[str]] = {}
    day = start
    while day <= end:
        windows = _windows_for(rules, day)
        if not windows or _day_fully_closed(exceptions, day):
            closed_dates.append(day.isoformat())
            day += timedelta(days=1)
            continue
        blocked_hours: list[str] = []
        taken_hours: list[str] = []
        for hour in BOOKING_HOURS:
            slot_start = datetime.combine(day, time(hour, 0), tzinfo=TUNIS)
            slot_end = slot_start + timedelta(minutes=BOOKING_MINUTES)
            label = f"{hour:02d}:00"
            if not _slot_inside_windows(slot_start, slot_end, windows) or any(
                _overlaps(slot_start, slot_end, block_start, block_end) for block_start, block_end in blocked
            ) or _exception_covers(exceptions, slot_start, slot_end):
                blocked_hours.append(label)
            elif any(_overlaps(slot_start, slot_end, busy_start, busy_end) for busy_start, busy_end in busy):
                taken_hours.append(label)
        if len(blocked_hours) + len(taken_hours) == len(BOOKING_HOURS):
            closed_dates.append(day.isoformat())
        if blocked_hours or taken_hours:
            unavailable_hours[day.isoformat()] = blocked_hours + taken_hours
        day += timedelta(days=1)
    return UnavailabilityResponse(closed_dates=closed_dates, unavailable_hours=unavailable_hours)


@app.get("/api/professionals/{id}/unavailability", response_model=UnavailabilityResponse)
def get_unavailability(
    id: UUID,
    start: date = Query(...),
    end: date = Query(...),
    db: Session = Depends(get_db),
):
    if end < start:
        raise HTTPException(status_code=422, detail="end must be on or after start")
    if not db.query(models.SpecialistDB).filter(models.SpecialistDB.id == id).first():
        raise HTTPException(status_code=404, detail="Professional not found")
    return _collect_unavailability(db, id, start, end)


def _default_professional(db: Session, user: Optional[CurrentUser] = None) -> models.SpecialistDB:
    if user and user.role == "professional":
        professional = db.query(models.SpecialistDB).filter(models.SpecialistDB.id == user.id).first()
        if professional:
            return professional
    professional = _professionals_query(db).first()
    if not professional:
        raise HTTPException(status_code=404, detail="Professional not found")
    return professional


@app.get("/api/services", response_model=List[dict])
def list_services(db: Session = Depends(get_db), user: Optional[CurrentUser] = Depends(get_optional_user)):
    professional = _default_professional(db, user)
    return [
        {
            "id": str(item.id),
            "name": item.name,
            "duration_min": item.duration_min,
            "price_dt": float(item.price_dt),
            "description": item.description,
            "active": item.active,
        }
        for item in db.query(models.ServiceDB)
        .filter(models.ServiceDB.professional_id == professional.id)
        .order_by(models.ServiceDB.name)
        .all()
    ]


@app.post("/api/services", response_model=dict, status_code=status.HTTP_201_CREATED)
def create_service(
    payload: ServicePayload,
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    professional = _default_professional(db, user)
    item = models.ServiceDB(professional_id=professional.id, **payload.model_dump())
    db.add(item)
    db.commit()
    db.refresh(item)
    return {"id": str(item.id), **payload.model_dump()}


@app.put("/api/services/{id}", response_model=dict)
def update_service(
    id: str,
    payload: ServicePayload,
    db: Session = Depends(get_db),
):
    item = db.query(models.ServiceDB).filter(models.ServiceDB.id == id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Service not found")
    for key, value in payload.model_dump().items():
        setattr(item, key, value)
    db.commit()
    return {"id": str(item.id), **payload.model_dump()}


@app.delete("/api/services/{id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_service(id: str, db: Session = Depends(get_db)):
    item = db.query(models.ServiceDB).filter(models.ServiceDB.id == id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Service not found")
    db.delete(item)
    db.commit()


@app.get("/api/availability", response_model=AvailabilityResponse)
def get_professional_availability(
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    professional = _default_professional(db, user)
    rules = db.query(models.AvailabilityRuleDB).filter(models.AvailabilityRuleDB.professional_id == professional.id).all()
    grouped = {day: [] for day in range(7)}
    duration = 30
    for rule in rules:
        grouped[rule.day_of_week].append(TimePeriod(start_time=_hhmm(rule.start_time), end_time=_hhmm(rule.end_time)))
        duration = rule.slot_duration
    return AvailabilityResponse(
        professional_id=professional.id,
        days=[AvailabilityDay(day_of_week=day, enabled=bool(periods), periods=periods) for day, periods in grouped.items()],
        slot_duration=duration,
    )


@app.put("/api/availability", response_model=AvailabilityResponse)
def update_availability(
    payload: AvailabilityUpdate,
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    professional = _default_professional(db, user)
    db.query(models.AvailabilityRuleDB).filter(models.AvailabilityRuleDB.professional_id == professional.id).delete()
    for day in payload.days:
        if day.enabled:
            for period in day.periods:
                db.add(
                    models.AvailabilityRuleDB(
                        professional_id=professional.id,
                        day_of_week=day.day_of_week,
                        start_time=_parse_time(period.start_time),
                        end_time=_parse_time(period.end_time),
                        slot_duration=payload.slot_duration,
                    )
                )
    db.commit()
    return AvailabilityResponse(professional_id=professional.id, days=payload.days, slot_duration=payload.slot_duration)


@app.get("/api/time-off", response_model=List[dict])
def list_time_off(db: Session = Depends(get_db), user: Optional[CurrentUser] = Depends(get_optional_user)):
    professional = _default_professional(db, user)
    return [
        {
            "id": str(item.id),
            "start_date": item.exception_date.isoformat(),
            "end_date": item.exception_date.isoformat(),
            "reason": item.reason,
        }
        for item in db.query(models.AvailabilityExceptionDB)
        .filter(models.AvailabilityExceptionDB.professional_id == professional.id)
        .order_by(models.AvailabilityExceptionDB.exception_date)
        .all()
    ]


@app.post("/api/time-off", response_model=dict, status_code=status.HTTP_201_CREATED)
def create_time_off(
    payload: TimeOffPayload,
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    professional = _default_professional(db, user)
    if payload.end_date < payload.start_date:
        raise HTTPException(status_code=422, detail="end_date must be on or after start_date")
    current = payload.start_date
    created = []
    while current <= payload.end_date:
        item = models.AvailabilityExceptionDB(
            professional_id=professional.id,
            exception_date=current,
            reason=payload.reason,
        )
        db.add(item)
        created.append(item)
        current += timedelta(days=1)
    db.commit()
    return {"id": str(created[0].id), "start_date": payload.start_date, "end_date": payload.end_date, "reason": payload.reason}


@app.delete("/api/time-off/{id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_time_off(id: int, db: Session = Depends(get_db)):
    item = db.query(models.AvailabilityExceptionDB).filter(models.AvailabilityExceptionDB.id == id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Time off not found")
    db.delete(item)
    db.commit()


def _require_doctor(db: Session, user: Optional[CurrentUser]) -> models.SpecialistDB:
    if not user or user.role != "professional":
        raise HTTPException(status_code=401, detail="Connectez-vous en tant que médecin.")
    professional = db.query(models.SpecialistDB).filter(models.SpecialistDB.id == user.id).first()
    if not professional:
        raise HTTPException(status_code=404, detail="Professional not found")
    return professional


def _blocked_slot_payload(item: models.BlockedSlotDB) -> dict:
    start = models._as_tunis(item.start_time)
    end = models._as_tunis(item.end_time)
    all_day = (
        start.hour == 0
        and start.minute == 0
        and end.date() == start.date() + timedelta(days=1)
        and end.hour == 0
        and end.minute == 0
    )
    return {
        "id": item.id,
        "date": start.date().isoformat(),
        "start_time": start.isoformat(),
        "end_time": end.isoformat(),
        "start_label": start.strftime("%H:%M"),
        "end_label": None if all_day else end.strftime("%H:%M"),
        "all_day": all_day,
        "reason": item.reason,
    }


@app.get("/api/blocked-slots", response_model=List[dict])
def list_blocked_slots(
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    doctor = _require_doctor(db, user)
    rows = (
        db.query(models.BlockedSlotDB)
        .filter(models.BlockedSlotDB.doctor_id == doctor.id)
        .order_by(models.BlockedSlotDB.start_time)
        .all()
    )
    return [_blocked_slot_payload(item) for item in rows]


@app.post("/api/blocked-slots", response_model=dict, status_code=status.HTTP_201_CREATED)
def create_blocked_slot(
    payload: BlockedSlotCreate,
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    doctor = _require_doctor(db, user)
    if payload.all_day:
        start_at = datetime.combine(payload.date, time.min, tzinfo=TUNIS)
        end_at = start_at + timedelta(days=1)
    else:
        if not payload.start_time or not payload.end_time:
            raise HTTPException(status_code=422, detail="Indiquez l'heure de début et l'heure de fin.")
        start_at = datetime.combine(payload.date, _parse_time(payload.start_time), tzinfo=TUNIS)
        end_at = datetime.combine(payload.date, _parse_time(payload.end_time), tzinfo=TUNIS)
        if end_at <= start_at:
            raise HTTPException(status_code=422, detail="L'heure de fin doit être après l'heure de début.")
    item = models.BlockedSlotDB(
        doctor_id=doctor.id,
        start_time=start_at,
        end_time=end_at,
        reason=(payload.reason or "").strip() or None,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return _blocked_slot_payload(item)


@app.delete("/api/blocked-slots/{id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_blocked_slot(
    id: int,
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    doctor = _require_doctor(db, user)
    item = (
        db.query(models.BlockedSlotDB)
        .filter(models.BlockedSlotDB.id == id, models.BlockedSlotDB.doctor_id == doctor.id)
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Indisponibilité introuvable.")
    db.delete(item)
    db.commit()


@app.post("/api/appointments", response_model=AppointmentResponse, status_code=status.HTTP_201_CREATED)
def create_appointment(
    payload: AppointmentCreate,
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    professional = db.query(models.SpecialistDB).filter(
        models.SpecialistDB.id == payload.professional_id,
    ).first()
    if not professional:
        raise HTTPException(status_code=404, detail="Professional not found")
    if payload.date < date.today():
        raise HTTPException(status_code=422, detail="Appointment date cannot be in the past")
    _require_hourly_slot(payload.start_time)

    if not user or user.role != "client":
        raise HTTPException(status_code=401, detail="Connectez-vous en tant que patient pour réserver.")
    start_at, end_at = _slot(payload.date, payload.start_time)

    try:
        blocked = (
            db.query(models.BlockedSlotDB)
            .filter(
                models.BlockedSlotDB.doctor_id == payload.professional_id,
                models.BlockedSlotDB.start_time < end_at,
                models.BlockedSlotDB.end_time > start_at,
            )
            .with_for_update()
            .first()
        )
        taken = (
            db.query(models.AppointmentDB)
            .filter(
                models.AppointmentDB.specialist_id == payload.professional_id,
                models.AppointmentDB.status.in_(HELD_STATUSES),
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
        rules = db.query(models.AvailabilityRuleDB).filter(
            models.AvailabilityRuleDB.professional_id == payload.professional_id
        ).all()
        exceptions = db.query(models.AvailabilityExceptionDB).filter(
            models.AvailabilityExceptionDB.professional_id == payload.professional_id
        ).all()
        outside_hours = (
            not _windows_for(rules, payload.date)
            or _day_fully_closed(exceptions, payload.date)
            or not _slot_inside_windows(start_at, end_at, _windows_for(rules, payload.date))
            or _exception_covers(exceptions, start_at, end_at)
        )
        if blocked or taken or outside_hours:
            raise HTTPException(status_code=409, detail="Ce créneau n'est pas disponible")

        profile = db.query(models.ProfileDB).filter(models.ProfileDB.id == user.id).first()
        if profile:
            if payload.client_name.strip():
                profile.full_name = payload.client_name.strip()
            if payload.client_phone:
                profile.phone = payload.client_phone

        item = models.AppointmentDB(
            specialist_id=payload.professional_id,
            client_id=user.id,
            starts_at=start_at,
            ends_at=end_at,
            status="pending",
            client_note=(user.email or payload.client_email or "").strip(),
        )
        db.add(item)
        db.flush()
        db.add(
            models.AppointmentEventDB(
                appointment_id=item.id,
                actor_id=user.id,
                to_status="pending",
            )
        )
        client_name = payload.client_name.strip() or (profile.full_name if profile else "Un patient")
        db.add(
            models.NotificationDB(
                user_id=professional.id,
                type="appointment_pending",
                text=(
                    f"{client_name} a demandé un rendez-vous le "
                    f"{payload.date.strftime('%d/%m/%Y')} à {payload.start_time}. "
                    "Cette demande est en attente de votre validation."
                ),
                is_read=False,
            )
        )
        db.commit()
        db.refresh(item)
        return _appointment_response(item)
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="This time slot is already booked") from exc


@app.get("/api/appointments", response_model=List[AppointmentResponse])
def list_appointments(
    start: Optional[date] = None,
    end: Optional[date] = None,
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    query = db.query(models.AppointmentDB).options(
        joinedload(models.AppointmentDB.specialist).joinedload(models.SpecialistDB.profile),
        joinedload(models.AppointmentDB.client),
    )
    if user and user.role == "professional":
        query = query.filter(models.AppointmentDB.specialist_id == user.id)
    elif user and user.role == "client":
        query = query.filter(models.AppointmentDB.client_id == user.id)
    query = query.filter(models.AppointmentDB.status != "archived")
    if start:
        query = query.filter(func.date(models.AppointmentDB.starts_at) >= start)
    if end:
        query = query.filter(func.date(models.AppointmentDB.starts_at) <= end)
    return [_appointment_response(item) for item in query.order_by(models.AppointmentDB.starts_at).all()]


def _locked_appointment(id: int, db: Session) -> models.AppointmentDB:
    item = (
        db.query(models.AppointmentDB)
        .filter(models.AppointmentDB.id == id)
        .with_for_update()
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Appointment not found")
    return item


def _clean_message(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned[:500] or None


def _change_status(id: int, new_status: str, db: Session, note: Optional[str] = None, save_note: bool = False) -> AppointmentResponse:
    item = _locked_appointment(id, db)
    previous = item.status
    item.status = new_status
    if save_note:
        item.specialist_note = note
    db.add(
        models.AppointmentEventDB(
            appointment_id=item.id,
            actor_id=item.specialist_id,
            from_status=previous,
            to_status=new_status,
            note=note,
        )
    )
    db.commit()
    db.refresh(item)
    return _appointment_response(item)


def _slot_taken(db: Session, specialist_id, start_at: datetime, exclude_id: Optional[int] = None) -> bool:
    query = db.query(models.AppointmentDB).filter(
        models.AppointmentDB.specialist_id == specialist_id,
        models.AppointmentDB.status.in_(["pending", "confirmed", "reschedule_proposed"]),
        or_(
            models.AppointmentDB.starts_at == start_at,
            models.AppointmentDB.proposed_starts_at == start_at,
        ),
    )
    if exclude_id is not None:
        query = query.filter(models.AppointmentDB.id != exclude_id)
    return query.first() is not None


def _profile_name(db: Session, user_id, fallback: str) -> str:
    profile = db.query(models.ProfileDB).filter(models.ProfileDB.id == user_id).first()
    return profile.full_name if profile and profile.full_name else fallback


@app.post("/api/appointments/{id}/confirm", response_model=AppointmentResponse)
def confirm_appointment(id: int, db: Session = Depends(get_db)):
    item = _locked_appointment(id, db)
    if item.status != "pending":
        raise HTTPException(status_code=409, detail="Seule une demande en attente peut être acceptée.")
    return _change_status(id, "confirmed", db)


@app.post("/api/appointments/{id}/reject", response_model=AppointmentResponse)
def reject_appointment(id: int, db: Session = Depends(get_db)):
    return _change_status(id, "cancelled", db)


@app.post("/api/appointments/{id}/cancel", response_model=AppointmentResponse)
def cancel_appointment(
    id: int,
    payload: AppointmentNote = Body(default_factory=AppointmentNote),
    db: Session = Depends(get_db),
):
    item = _locked_appointment(id, db)
    message = _clean_message(payload.message)
    if item.status == "pending":
        when = f"{item.date.strftime('%d/%m/%Y')} à {item.start_time}"
        doctor = _profile_name(db, item.specialist_id, "Votre spécialiste")
        text = f"Dr. {doctor} a refusé votre rendez-vous du {when}."
        if message:
            text = f"{text} {message}"
        db.add(
            models.NotificationDB(
                user_id=item.client_id,
                type="appointment_refused",
                text=text,
                is_read=False,
            )
        )
    return _change_status(id, "cancelled", db, note=message, save_note=True)


@app.post("/api/appointments/{id}/archive", response_model=AppointmentResponse)
def archive_appointment(id: int, db: Session = Depends(get_db)):
    item = _locked_appointment(id, db)
    if item.status not in {"confirmed", "cancelled", "reschedule_proposed"}:
        raise HTTPException(status_code=409, detail="Un rendez-vous en attente ne peut pas être supprimé.")
    return _change_status(id, "archived", db)


@app.post("/api/appointments/{id}/propose-reschedule", response_model=AppointmentResponse)
def propose_reschedule(id: int, payload: AppointmentReschedule, db: Session = Depends(get_db)):
    if payload.proposed_date < date.today():
        raise HTTPException(status_code=422, detail="La nouvelle date ne peut pas être dans le passé")
    item = _locked_appointment(id, db)
    if item.status not in {"pending", "confirmed"}:
        raise HTTPException(status_code=409, detail="Ce rendez-vous ne peut plus être reporté.")
    previous = item.status
    new_start, new_end = _slot(payload.proposed_date, payload.proposed_start_time)
    if new_start <= datetime.now(TUNIS):
        raise HTTPException(status_code=422, detail="Le nouveau créneau doit être à venir.")
    if new_start == item.starts_at:
        raise HTTPException(status_code=422, detail="Choisissez un créneau différent.")
    if _slot_taken(db, item.specialist_id, new_start, item.id):
        raise HTTPException(status_code=409, detail="Ce créneau est déjà pris")
    original = f"{item.date.strftime('%d/%m/%Y')} à {item.start_time}"
    proposed = f"{payload.proposed_date.strftime('%d/%m/%Y')} à {payload.proposed_start_time}"
    message = _clean_message(payload.message)
    item.proposed_starts_at = new_start
    item.proposed_ends_at = new_end
    item.status = "reschedule_proposed"
    item.specialist_note = message
    doctor = _profile_name(db, item.specialist_id, "Votre spécialiste")
    notice = (
        f"Dr. {doctor} propose de reporter votre rendez-vous du {original} "
        f"au {proposed}. Vous pouvez accepter ou refuser cette proposition."
    )
    if message:
        notice = f"{notice} {message}"
    db.add(
        models.AppointmentEventDB(
            appointment_id=item.id,
            actor_id=item.specialist_id,
            from_status=previous,
            to_status="reschedule_proposed",
            note=message,
        )
    )
    db.add(
        models.NotificationDB(
            user_id=item.client_id,
            type="reschedule_proposed",
            text=notice,
            is_read=False,
        )
    )
    db.commit()
    db.refresh(item)
    return _appointment_response(item)


@app.post("/api/appointments/{id}/accept-reschedule", response_model=AppointmentResponse)
def accept_reschedule(id: int, db: Session = Depends(get_db)):
    item = _locked_appointment(id, db)
    if item.status != "reschedule_proposed" or item.proposed_starts_at is None or item.proposed_ends_at is None:
        raise HTTPException(status_code=409, detail="Aucune proposition de report à accepter.")
    if _slot_taken(db, item.specialist_id, item.proposed_starts_at, item.id):
        raise HTTPException(status_code=409, detail="Ce créneau est déjà pris")
    accepted = f"{item.proposed_date.strftime('%d/%m/%Y')} à {item.proposed_start_time}"
    item.starts_at = item.proposed_starts_at
    item.ends_at = item.proposed_ends_at
    item.proposed_starts_at = None
    item.proposed_ends_at = None
    item.status = "confirmed"
    patient = _profile_name(db, item.client_id, "Le patient")
    db.add(
        models.AppointmentEventDB(
            appointment_id=item.id,
            actor_id=item.client_id,
            from_status="reschedule_proposed",
            to_status="confirmed",
            note="Report accepté par le patient",
        )
    )
    db.add(
        models.NotificationDB(
            user_id=item.specialist_id,
            type="reschedule_accepted",
            text=f"{patient} a accepté le report. Le rendez-vous du {accepted} est confirmé.",
            is_read=False,
        )
    )
    db.commit()
    db.refresh(item)
    return _appointment_response(item)


@app.post("/api/appointments/{id}/decline-reschedule", response_model=AppointmentResponse)
def decline_reschedule(id: int, db: Session = Depends(get_db)):
    item = _locked_appointment(id, db)
    if item.status != "reschedule_proposed":
        raise HTTPException(status_code=409, detail="Aucune proposition de report à refuser.")
    original = f"{item.date.strftime('%d/%m/%Y')} à {item.start_time}"
    item.proposed_starts_at = None
    item.proposed_ends_at = None
    item.status = "cancelled"
    patient = _profile_name(db, item.client_id, "Le patient")
    db.add(
        models.AppointmentEventDB(
            appointment_id=item.id,
            actor_id=item.client_id,
            from_status="reschedule_proposed",
            to_status="cancelled",
            note="Report refusé par le patient",
        )
    )
    db.add(
        models.NotificationDB(
            user_id=item.specialist_id,
            type="reschedule_declined",
            text=f"{patient} a refusé le report du rendez-vous du {original}. Le rendez-vous est annulé.",
            is_read=False,
        )
    )
    db.commit()
    db.refresh(item)
    return _appointment_response(item)


@app.get("/api/holidays")
def list_holidays(year: int = Query(default_factory=lambda: date.today().year)):
    return []


@app.get("/api/booking-rules")
def get_booking_rules():
    return {
        "min_notice_hours": 2,
        "max_advance_days": 60,
        "buffer_minutes": 0,
        "confirmation_mode": "manual",
        "reminder_hours": 24,
    }


@app.get("/api/clients")
def list_clients():
    return []


class NotificationResponse(BaseModel):
    id: int
    type: str
    text: str
    created_at: datetime
    read: bool


def _require_user(user: Optional[CurrentUser]) -> CurrentUser:
    if not user:
        raise HTTPException(status_code=401, detail="Session expirée, veuillez vous reconnecter.")
    return user


def _notification_response(item: models.NotificationDB) -> NotificationResponse:
    return NotificationResponse(
        id=item.id,
        type=item.type,
        text=item.text,
        created_at=item.created_at,
        read=item.is_read,
    )


@app.get("/api/notifications", response_model=List[NotificationResponse])
def list_notifications(
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    current = _require_user(user)
    rows = (
        db.query(models.NotificationDB)
        .filter(models.NotificationDB.user_id == current.id)
        .order_by(models.NotificationDB.created_at.desc(), models.NotificationDB.id.desc())
        .limit(50)
        .all()
    )
    return [_notification_response(item) for item in rows]


@app.post("/api/notifications/{id}/read")
def read_notification(
    id: int,
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    current = _require_user(user)
    item = (
        db.query(models.NotificationDB)
        .filter(models.NotificationDB.id == id, models.NotificationDB.user_id == current.id)
        .first()
    )
    if item is None:
        raise HTTPException(status_code=404, detail="Notification introuvable.")
    item.is_read = True
    db.commit()
    return {"ok": True}


@app.post("/api/notifications/read")
def read_notifications(
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    current = _require_user(user)
    (
        db.query(models.NotificationDB)
        .filter(models.NotificationDB.user_id == current.id, models.NotificationDB.is_read.is_(False))
        .update({models.NotificationDB.is_read: True}, synchronize_session=False)
    )
    db.commit()
    return {"ok": True}


@app.delete("/api/notifications", status_code=status.HTTP_204_NO_CONTENT)
def clear_notifications(
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    current = _require_user(user)
    (
        db.query(models.NotificationDB)
        .filter(models.NotificationDB.user_id == current.id)
        .delete(synchronize_session=False)
    )
    db.commit()


class ChatRequestBody(BaseModel):
    conversation_id: Optional[UUID] = None
    professional_id: UUID
    message: str = Field(min_length=1, max_length=2000)


class ChatSuggestionBody(BaseModel):
    label: str
    value: str


class ChatResponseBody(BaseModel):
    conversation_id: UUID
    reply: str
    intent: str
    suggestions: Optional[List[ChatSuggestionBody]] = None
    appointment: Optional[dict] = None


@app.get("/api/chat")
def latest_chat(
    professional_id: UUID,
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    if not user or user.role != "client":
        raise HTTPException(status_code=401, detail="Connectez-vous en tant que patient pour utiliser l'assistant.")
    conversation = (
        db.query(models.ConversationDB)
        .filter(
            models.ConversationDB.client_id == user.id,
            models.ConversationDB.specialist_id == professional_id,
        )
        .order_by(models.ConversationDB.updated_at.desc())
        .first()
    )
    if conversation is None:
        return {"conversation_id": None, "messages": []}
    rows = (
        db.query(models.MessageDB)
        .filter(models.MessageDB.conversation_id == conversation.id)
        .order_by(models.MessageDB.created_at, models.MessageDB.id)
        .all()
    )
    return {
        "conversation_id": str(conversation.id),
        "messages": [
            {
                "role": row.role,
                "text": row.text,
                "created_at": row.created_at.isoformat() if row.created_at else "",
            }
            for row in rows
        ],
    }


@app.post("/api/chat", response_model=ChatResponseBody)
def post_chat(
    payload: ChatRequestBody,
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
):
    if not user or user.role != "client":
        raise HTTPException(status_code=401, detail="Connectez-vous en tant que patient pour utiliser l'assistant.")
    message = payload.message.strip()
    if not message:
        raise HTTPException(status_code=422, detail="Le message est vide.")
    try:
        return chat_reply.answer(
            db,
            client_id=user.id,
            specialist_id=payload.professional_id,
            conversation_id=payload.conversation_id,
            message=message,
            client_email=user.email or "",
        )
    except HTTPException:
        raise
    except (ClientDisconnect, ClientDisconnected):
        raise
    except Exception as exc:
        print(f"[chat] {type(exc).__name__}: {chat_reply.public_error(exc)}")
        raise HTTPException(status_code=502, detail="L'assistant est momentanément indisponible.") from None
