"""Seed default doctor/client accounts in Supabase Auth, profiles, and specialists."""

from __future__ import annotations

import os
from pathlib import Path
from uuid import UUID

import httpx
from dotenv import load_dotenv
from sqlalchemy.orm import Session

load_dotenv(Path(__file__).resolve().parent / ".env")

import models
from database import SessionLocal

SUPABASE_URL = (os.getenv("SUPABASE_URL") or "").rstrip("/")
SERVICE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("SUPABASE_SECRET_KEY") or ""

DOCTOR = {
    "full_name": "Test Professional",
    "role": "professional",
    "phone": "20111222",
    "specialty": "Dentiste",
    "clinic_address": "Avenue Habib Bourguiba, Tunis",
}

CLIENT = {
    "full_name": "Test Client",
    "role": "client",
    "phone": "22111222",
    "specialty": None,
    "clinic_address": None,
}


def _configured_account(template: dict, role: str) -> dict:
    prefix = f"SEED_{role.upper()}"
    email = os.getenv(f"{prefix}_EMAIL", "").strip()
    password = os.getenv(f"{prefix}_PASSWORD", "")
    missing = [
        name
        for name, value in (
            (f"{prefix}_EMAIL", email),
            (f"{prefix}_PASSWORD", password),
        )
        if not value
    ]
    if missing:
        raise RuntimeError(f"Set the required seed settings: {', '.join(missing)}")

    account = {**template, "email": email, "password": password}
    legacy_email = os.getenv(f"{prefix}_LEGACY_EMAIL", "").strip()
    if legacy_email:
        account["legacy_email"] = legacy_email
    return account


def _headers() -> dict[str, str]:
    return {
        "apikey": SERVICE_KEY,
        "Authorization": f"Bearer {SERVICE_KEY}",
        "Content-Type": "application/json",
    }


def _find_auth_user(email: str) -> dict | None:
    with httpx.Client(timeout=20) as client:
        page = 1
        while page <= 10:
            response = client.get(
                f"{SUPABASE_URL}/auth/v1/admin/users",
                headers=_headers(),
                params={"page": page, "per_page": 200},
            )
            response.raise_for_status()
            users = response.json().get("users") or []
            match = next((user for user in users if (user.get("email") or "").lower() == email.lower()), None)
            if match:
                return match
            if len(users) < 200:
                return None
            page += 1
    return None


def _delete_auth_user(user_id: str) -> None:
    with httpx.Client(timeout=20) as client:
        response = client.delete(
            f"{SUPABASE_URL}/auth/v1/admin/users/{user_id}",
            headers=_headers(),
        )
        if response.status_code not in {200, 204, 404}:
            response.raise_for_status()


def _account_payload(account: dict) -> dict:
    return {
        "email": account["email"],
        "password": account["password"],
        "email_confirm": True,
        "user_metadata": {
            "full_name": account["full_name"],
            "role": account["role"],
            "phone": account["phone"],
            "specialty": account["specialty"],
            "clinic_address": account["clinic_address"],
            "profile_completed": True,
        },
        "app_metadata": {"role": account["role"]},
    }


def _upsert_auth_user(account: dict) -> str:
    current = _find_auth_user(account["email"])
    legacy_email = account.get("legacy_email")
    legacy = _find_auth_user(legacy_email) if legacy_email and legacy_email != account["email"] else None
    existing = current or legacy
    payload = _account_payload(account)
    with httpx.Client(timeout=20) as client:
        if existing:
            user_id = existing["id"]
            response = client.put(
                f"{SUPABASE_URL}/auth/v1/admin/users/{user_id}",
                headers=_headers(),
                json=payload,
            )
            response.raise_for_status()
            if current and legacy and current["id"] != legacy["id"]:
                _delete_auth_user(legacy["id"])
            return user_id
        response = client.post(
            f"{SUPABASE_URL}/auth/v1/admin/users",
            headers=_headers(),
            json=payload,
        )
        if response.status_code in {400, 422} and "already" in response.text.lower():
            found = _find_auth_user(account["email"])
            if found:
                return found["id"]
        response.raise_for_status()
        return response.json()["id"]


def _profile_role(account: dict) -> str:
    return "specialist" if account["role"] in {"professional", "doctor", "specialist"} else "client"


def _upsert_profile(db: Session, user_id: str, account: dict) -> None:
    profile = db.query(models.ProfileDB).filter(models.ProfileDB.id == UUID(user_id)).first()
    if not profile:
        profile = models.ProfileDB(id=UUID(user_id))
        db.add(profile)
    profile.full_name = account["full_name"]
    profile.role = _profile_role(account)
    profile.phone = account["phone"]
    profile.timezone = "Africa/Tunis"


def _upsert_doctor_specialist(db: Session, user_id: str, doctor: dict) -> None:
    from datetime import time

    specialist_id = UUID(user_id)
    specialist = db.query(models.SpecialistDB).filter(models.SpecialistDB.id == specialist_id).first()
    if not specialist:
        specialist = models.SpecialistDB(id=specialist_id)
        db.add(specialist)
    specialist.bio = doctor["clinic_address"]
    specialist.is_active = True
    db.flush()

    specialty = db.query(models.SpecialtyDB).filter(models.SpecialtyDB.name == doctor["specialty"]).first()
    if not specialty:
        specialty = models.SpecialtyDB(name=doctor["specialty"])
        db.add(specialty)
        db.flush()
    link = (
        db.query(models.SpecialistSpecialtyDB)
        .filter(
            models.SpecialistSpecialtyDB.specialist_id == specialist_id,
            models.SpecialistSpecialtyDB.specialty_id == specialty.id,
        )
        .first()
    )
    if not link:
        db.add(models.SpecialistSpecialtyDB(specialist_id=specialist_id, specialty_id=specialty.id))

    if not db.query(models.ServiceDB).filter(models.ServiceDB.professional_id == specialist_id).first():
        db.add(
            models.ServiceDB(
                professional_id=specialist_id,
                name="Consultation dentaire",
                duration_min=30,
                price_dt=80,
                description="Consultation et diagnostic",
                active=True,
            )
        )

    db.query(models.AvailabilityRuleDB).filter(
        models.AvailabilityRuleDB.professional_id == specialist_id
    ).delete(synchronize_session=False)
    db.flush()
    for day in range(0, 6):
        db.add(
            models.AvailabilityRuleDB(
                professional_id=specialist_id,
                day_of_week=day,
                start_time=time(8, 0),
                end_time=time(17, 0),
                slot_duration=30,
            )
        )


def seed_all() -> None:
    if not SUPABASE_URL or not SERVICE_KEY:
        print("Skipping auth seed: SUPABASE_URL or service key missing")
        return

    doctor = _configured_account(DOCTOR, "doctor")
    client = _configured_account(CLIENT, "client")
    doctor_id = _upsert_auth_user(doctor)
    client_id = _upsert_auth_user(client)

    db = SessionLocal()
    try:
        _upsert_profile(db, doctor_id, doctor)
        _upsert_profile(db, client_id, client)
        db.flush()
        _upsert_doctor_specialist(db, doctor_id, doctor)
        db.commit()
        print("Seeded demonstration doctor and client accounts.")
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    seed_all()
