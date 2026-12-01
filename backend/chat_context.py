"""Fresh specialist dossier and free hourly slots, computed from Postgres."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session, joinedload, selectinload

import models

TUNIS = ZoneInfo("Africa/Tunis")
WEEKDAYS = ("Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche")
BUSY_STATUSES = ("pending", "confirmed", "reschedule_proposed")


class ServiceOffer(BaseModel):
    id: str
    name: str
    duration_min: int
    price_dt: float
    description: str | None = None
    free_slots: list["FreeSlot"] = Field(default_factory=list)


class AvailabilityWindow(BaseModel):
    weekday: int
    weekday_label: str
    start_time: str
    end_time: str


class FreeSlot(BaseModel):
    date: date
    start_time: str
    end_time: str


class SpecialistDossier(BaseModel):
    id: UUID
    name: str
    specialty: str
    phone: str
    address: str
    availability: list[AvailabilityWindow]
    services: list[ServiceOffer]


ServiceOffer.model_rebuild()


def build_specialist_dossier(
    db: Session,
    specialist_id: UUID,
    *,
    start: date | None = None,
    days: int = 14,
    now: datetime | None = None,
) -> SpecialistDossier:
    if days < 1:
        raise HTTPException(status_code=422, detail="La période demandée est vide.")
    moment = now.astimezone(TUNIS) if now else datetime.now(TUNIS)
    first_day = start or moment.date()
    specialist = (
        db.query(models.SpecialistDB)
        .options(
            joinedload(models.SpecialistDB.profile),
            selectinload(models.SpecialistDB.specialty_links).joinedload(models.SpecialistSpecialtyDB.specialty),
        )
        .filter(models.SpecialistDB.id == specialist_id)
        .first()
    )
    if not specialist:
        raise HTTPException(status_code=404, detail="Professional not found")

    services = (
        db.query(models.ServiceDB)
        .filter(
            models.ServiceDB.professional_id == specialist_id,
            models.ServiceDB.active.is_(True),
        )
        .order_by(models.ServiceDB.name)
        .all()
    )
    rules = (
        db.query(models.AvailabilityRuleDB)
        .filter(models.AvailabilityRuleDB.professional_id == specialist_id)
        .all()
    )
    exceptions = (
        db.query(models.AvailabilityExceptionDB)
        .filter(models.AvailabilityExceptionDB.professional_id == specialist_id)
        .all()
    )
    horizon = datetime.combine(first_day + timedelta(days=days), time.min, tzinfo=TUNIS)
    opening = datetime.combine(first_day, time.min, tzinfo=TUNIS)
    busy = _busy_intervals(db, specialist_id, opening, horizon)
    blocked_ranges = _blocked_ranges(db, specialist_id, opening, horizon)

    offers = []
    for service in services:
        duration = service.duration_min or 30
        offers.append(
            ServiceOffer(
                id=str(service.id),
                name=service.name,
                duration_min=duration,
                price_dt=float(service.price_dt or 0),
                description=service.description,
                free_slots=_free_slots(first_day, days, duration, rules, exceptions, busy, blocked_ranges, moment),
            )
        )

    return SpecialistDossier(
        id=specialist.id,
        name=specialist.name,
        specialty=specialist.specialty,
        phone=specialist.phone,
        address=specialist.address,
        availability=[
            AvailabilityWindow(
                weekday=rule.day_of_week,
                weekday_label=WEEKDAYS[rule.day_of_week],
                start_time=_hhmm(rule.start_time),
                end_time=_hhmm(rule.end_time),
            )
            for rule in sorted(rules, key=lambda item: (item.day_of_week, _hhmm(item.start_time)))
        ],
        services=offers,
    )


def _free_slots(
    first_day: date,
    days: int,
    duration_min: int,
    rules: list[models.AvailabilityRuleDB],
    exceptions: list[models.AvailabilityExceptionDB],
    busy: list[tuple[datetime, datetime]],
    blocked_ranges: list[tuple[datetime, datetime]],
    now: datetime,
) -> list[FreeSlot]:
    slots: list[FreeSlot] = []
    for offset in range(days):
        day = first_day + timedelta(days=offset)
        if _day_closed(exceptions, day):
            continue
        blocked = _exception_intervals(exceptions, day)
        for window_start, window_end in _open_windows(rules, day):
            for start_at in _hourly_starts(day, window_start, window_end, duration_min):
                end_at = start_at + timedelta(minutes=duration_min)
                if start_at <= now:
                    continue
                if any(_overlaps(start_at, end_at, block_start, block_end) for block_start, block_end in blocked):
                    continue
                if any(_overlaps(start_at, end_at, block_start, block_end) for block_start, block_end in blocked_ranges):
                    continue
                if any(_overlaps(start_at, end_at, busy_start, busy_end) for busy_start, busy_end in busy):
                    continue
                slots.append(
                    FreeSlot(
                        date=day,
                        start_time=start_at.strftime("%H:%M"),
                        end_time=end_at.strftime("%H:%M"),
                    )
                )
    return slots


def _open_windows(rules: list[models.AvailabilityRuleDB], day: date) -> list[tuple[time, time]]:
    weekday = day.weekday()
    windows = []
    for rule in rules:
        if rule.day_of_week != weekday:
            continue
        if rule.effective_from and day < rule.effective_from:
            continue
        if rule.effective_until and day > rule.effective_until:
            continue
        windows.append((rule.start_time, rule.end_time))
    return windows


def _day_closed(exceptions: list[models.AvailabilityExceptionDB], day: date) -> bool:
    return any(
        item.exception_date == day and (item.start_time is None or item.end_time is None)
        for item in exceptions
    )


def _exception_intervals(exceptions: list[models.AvailabilityExceptionDB], day: date) -> list[tuple[datetime, datetime]]:
    intervals = []
    for item in exceptions:
        if item.exception_date != day or item.start_time is None or item.end_time is None:
            continue
        intervals.append(
            (
                datetime.combine(day, item.start_time, tzinfo=TUNIS),
                datetime.combine(day, item.end_time, tzinfo=TUNIS),
            )
        )
    return intervals


def _hourly_starts(day: date, window_start: time, window_end: time, duration_min: int) -> list[datetime]:
    cursor = datetime.combine(day, window_start, tzinfo=TUNIS)
    if cursor.minute or cursor.second or cursor.microsecond:
        cursor = cursor.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
    limit = datetime.combine(day, window_end, tzinfo=TUNIS)
    starts = []
    while cursor + timedelta(minutes=duration_min) <= limit:
        starts.append(cursor)
        cursor += timedelta(hours=1)
    return starts


def _blocked_ranges(db: Session, specialist_id: UUID, opening: datetime, horizon: datetime) -> list[tuple[datetime, datetime]]:
    rows = (
        db.query(models.BlockedSlotDB)
        .filter(
            models.BlockedSlotDB.doctor_id == specialist_id,
            models.BlockedSlotDB.start_time < horizon,
            models.BlockedSlotDB.end_time > opening,
        )
        .all()
    )
    return [(_as_tunis(row.start_time), _as_tunis(row.end_time)) for row in rows]


def _busy_intervals(db: Session, specialist_id: UUID, opening: datetime, horizon: datetime) -> list[tuple[datetime, datetime]]:
    rows = (
        db.query(models.AppointmentDB)
        .filter(
            models.AppointmentDB.specialist_id == specialist_id,
            models.AppointmentDB.status.in_(BUSY_STATUSES),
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
    intervals: list[tuple[datetime, datetime]] = []
    for row in rows:
        intervals.append((_as_tunis(row.starts_at), _as_tunis(row.ends_at)))
        if row.proposed_starts_at is not None and row.proposed_ends_at is not None:
            intervals.append((_as_tunis(row.proposed_starts_at), _as_tunis(row.proposed_ends_at)))
    return intervals


def _overlaps(start: datetime, end: datetime, other_start: datetime, other_end: datetime) -> bool:
    return start < other_end and end > other_start


def _as_tunis(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=TUNIS)
    return value.astimezone(TUNIS)


def _hhmm(value: time) -> str:
    return value.strftime("%H:%M")
