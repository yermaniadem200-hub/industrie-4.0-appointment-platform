from datetime import datetime
from uuid import uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import BigInteger, Boolean, Column, Date, DateTime, ForeignKey, Integer, Numeric, SmallInteger, String, Time
from sqlalchemy.dialects.postgresql import ENUM as PG_ENUM
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from database import Base

TUNIS = ZoneInfo("Africa/Tunis")


def _as_tunis(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=TUNIS)
    return value.astimezone(TUNIS)

user_role = PG_ENUM("client", "specialist", "admin", name="user_role", create_type=False)
appointment_status = PG_ENUM(
    "pending",
    "confirmed",
    "rejected",
    "reschedule_proposed",
    "cancelled",
    "completed",
    "archived",
    name="appointment_status",
    create_type=False,
)


class ProfileDB(Base):
    __tablename__ = "profiles"

    id = Column(PG_UUID(as_uuid=True), primary_key=True)
    role = Column(user_role, nullable=False, default="client")
    full_name = Column(String, nullable=False)
    phone = Column(String, nullable=True)
    timezone = Column(String, nullable=False, default="Africa/Tunis")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    specialist = relationship("SpecialistDB", back_populates="profile", uselist=False)


class SpecialtyDB(Base):
    __tablename__ = "specialties"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    name = Column(String, nullable=False, unique=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class SpecialistDB(Base):
    """Primary key in Postgres is specialists.profile_id, not specialists.id."""

    __tablename__ = "specialists"

    id = Column("profile_id", PG_UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    license_number = Column(String, nullable=True)
    bio = Column(String, nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    profile = relationship("ProfileDB", back_populates="specialist", lazy="joined")
    specialty_links = relationship("SpecialistSpecialtyDB", back_populates="specialist", lazy="selectin")
    appointments = relationship("AppointmentDB", back_populates="specialist")

    @property
    def profile_id(self):
        return self.id

    @property
    def name(self) -> str:
        return self.profile.full_name if self.profile else ""

    @property
    def phone(self) -> str:
        return (self.profile.phone or "") if self.profile else ""

    @property
    def specialty(self) -> str:
        names = [link.specialty.name for link in self.specialty_links if link.specialty and link.specialty.name]
        return ", ".join(names)

    @property
    def address(self) -> str:
        return self.bio or ""

    @property
    def photo_url(self):
        return None


class SpecialistSpecialtyDB(Base):
    __tablename__ = "specialist_specialties"

    specialist_id = Column(PG_UUID(as_uuid=True), ForeignKey("specialists.profile_id", ondelete="CASCADE"), primary_key=True)
    specialty_id = Column(BigInteger, ForeignKey("specialties.id", ondelete="RESTRICT"), primary_key=True)

    specialist = relationship("SpecialistDB", back_populates="specialty_links")
    specialty = relationship("SpecialtyDB", lazy="joined")


class ServiceDB(Base):
    __tablename__ = "services"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    professional_id = Column(
        PG_UUID(as_uuid=True),
        ForeignKey("specialists.profile_id", ondelete="CASCADE"),
        nullable=False,
    )
    name = Column(String, nullable=False)
    duration_min = Column(Integer, nullable=False, default=30)
    price_dt = Column(Numeric(10, 2), nullable=False, default=0)
    description = Column(String, nullable=True)
    active = Column(Boolean, nullable=False, default=True)

    specialist = relationship("SpecialistDB")


class AvailabilityRuleDB(Base):
    __tablename__ = "availability_rules"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    professional_id = Column(
        "specialist_id",
        PG_UUID(as_uuid=True),
        ForeignKey("specialists.profile_id", ondelete="CASCADE"),
        nullable=False,
    )
    day_of_week = Column("weekday", SmallInteger, nullable=False)
    start_time = Column(Time, nullable=False)
    end_time = Column(Time, nullable=False)
    slot_duration = Column("slot_duration_minutes", Integer, nullable=False, default=30)
    effective_from = Column(Date, nullable=False, server_default=func.current_date())
    effective_until = Column(Date, nullable=True)


class AvailabilityExceptionDB(Base):
    __tablename__ = "availability_exceptions"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    professional_id = Column(
        "specialist_id",
        PG_UUID(as_uuid=True),
        ForeignKey("specialists.profile_id", ondelete="CASCADE"),
        nullable=False,
    )
    exception_date = Column(Date, nullable=False)
    start_time = Column(Time, nullable=True)
    end_time = Column(Time, nullable=True)
    reason = Column(String, nullable=True)


class BlockedSlotDB(Base):
    __tablename__ = "blocked_slots"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    doctor_id = Column(PG_UUID(as_uuid=True), ForeignKey("specialists.profile_id", ondelete="CASCADE"), nullable=False)
    start_time = Column(DateTime(timezone=True), nullable=False)
    end_time = Column(DateTime(timezone=True), nullable=False)
    reason = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class AppointmentDB(Base):
    __tablename__ = "appointments"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    client_id = Column(PG_UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="RESTRICT"), nullable=False)
    specialist_id = Column(PG_UUID(as_uuid=True), ForeignKey("specialists.profile_id", ondelete="RESTRICT"), nullable=False)
    starts_at = Column(DateTime(timezone=True), nullable=False)
    ends_at = Column(DateTime(timezone=True), nullable=False)
    status = Column(appointment_status, nullable=False, default="pending", server_default="pending")
    client_note = Column(String, nullable=True)
    specialist_note = Column(String, nullable=True)
    proposed_starts_at = Column(DateTime(timezone=True), nullable=True)
    proposed_ends_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    specialist = relationship("SpecialistDB", back_populates="appointments")
    client = relationship("ProfileDB", foreign_keys=[client_id])

    @property
    def professional_id(self):
        return self.specialist_id

    @property
    def client_name(self) -> str:
        return self.client.full_name if self.client else ""

    @property
    def client_phone(self) -> str:
        return (self.client.phone or "") if self.client else ""

    @property
    def client_email(self) -> str:
        return self.client_note or ""

    @property
    def professional_name(self) -> str:
        return self.specialist.name if self.specialist else "Professional"

    @property
    def service_id(self):
        return None

    @property
    def service_name(self):
        return None

    @property
    def date(self):
        return _as_tunis(self.starts_at).date() if isinstance(self.starts_at, datetime) else None

    @property
    def start_time(self) -> str:
        return _as_tunis(self.starts_at).strftime("%H:%M") if isinstance(self.starts_at, datetime) else ""

    @property
    def end_time(self) -> str:
        return _as_tunis(self.ends_at).strftime("%H:%M") if isinstance(self.ends_at, datetime) else ""

    @property
    def proposed_date(self):
        return _as_tunis(self.proposed_starts_at).date() if isinstance(self.proposed_starts_at, datetime) else None

    @property
    def proposed_start_time(self):
        return _as_tunis(self.proposed_starts_at).strftime("%H:%M") if isinstance(self.proposed_starts_at, datetime) else None


class AppointmentEventDB(Base):
    __tablename__ = "appointment_events"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    appointment_id = Column(BigInteger, ForeignKey("appointments.id", ondelete="CASCADE"), nullable=False)
    actor_id = Column(PG_UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="RESTRICT"), nullable=False)
    from_status = Column(appointment_status, nullable=True)
    to_status = Column(appointment_status, nullable=False)
    note = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    appointment = relationship("AppointmentDB")


class ConversationDB(Base):
    __tablename__ = "conversations"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, server_default=func.gen_random_uuid())
    client_id = Column(PG_UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    specialist_id = Column(
        PG_UUID(as_uuid=True),
        ForeignKey("specialists.profile_id", ondelete="RESTRICT"),
        nullable=False,
    )
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    messages = relationship("MessageDB", back_populates="conversation", cascade="all, delete-orphan")
    client = relationship("ProfileDB", foreign_keys=[client_id])


class MessageDB(Base):
    __tablename__ = "messages"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    conversation_id = Column(
        PG_UUID(as_uuid=True),
        ForeignKey("conversations.id", ondelete="CASCADE"),
        nullable=False,
    )
    role = Column(String, nullable=False)
    text = Column("text", String, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    conversation = relationship("ConversationDB", back_populates="messages")


class NotificationDB(Base):
    __tablename__ = "notifications"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id = Column(PG_UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    type = Column(String, nullable=False)
    text = Column("text", String, nullable=False)
    is_read = Column(Boolean, nullable=False, default=False, server_default="false")
    created_at = Column(DateTime(timezone=True), server_default=func.now())


__all__ = [
    "ProfileDB",
    "SpecialtyDB",
    "SpecialistDB",
    "SpecialistSpecialtyDB",
    "ServiceDB",
    "AvailabilityRuleDB",
    "AvailabilityExceptionDB",
    "BlockedSlotDB",
    "AppointmentDB",
    "AppointmentEventDB",
    "ConversationDB",
    "MessageDB",
    "NotificationDB",
]
