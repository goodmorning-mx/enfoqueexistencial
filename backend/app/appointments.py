"""Appointment requests, private tracking and atomic schedule protection."""

from datetime import date, datetime, time
from functools import lru_cache
from hashlib import sha256
from hmac import compare_digest
from typing import Annotated, Literal
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field, StringConstraints, UUID4, field_validator
from sqlalchemy import (
    JSON, CheckConstraint, Column, Date, DateTime, ForeignKey, Integer, MetaData,
    String, Table, delete, insert, select, update,
)
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

from app.config import get_settings
from app.database import create_database_engine

router = APIRouter(prefix="/appointments", tags=["appointments"])
metadata = MetaData()
requests = Table(
    "appointment_requests", metadata,
    Column("id", String(36), primary_key=True),
    Column("tracking_digest", String(64), unique=True, nullable=False),
    Column("day", Date, nullable=False, index=True),
    Column("hours", JSON, nullable=False),
    Column("name", String(100), nullable=False),
    Column("place", String(300), nullable=False),
    Column("modality", String(12), nullable=False),
    Column("plan", String(12), nullable=False),
    Column("payment", String(24), nullable=False),
    Column("status", String(12), nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False),
    CheckConstraint("status IN ('pending', 'confirmed', 'declined', 'cancelled')", name="valid_appointment_status"),
)
occupied_hours = Table(
    "appointment_occupied_hours", metadata,
    Column("day", Date, primary_key=True),
    Column("hour", Integer, primary_key=True),
    Column("appointment_id", String(36), ForeignKey("appointment_requests.id"), nullable=False, index=True),
    CheckConstraint("hour BETWEEN 15 AND 22", name="valid_occupied_hour"),
)

HOURS = tuple(range(15, 22))
LOCAL_TIME = ZoneInfo("America/Mexico_City")
auth = HTTPBearer(auto_error=False)
db_engine = lru_cache(maxsize=1)(create_database_engine)


class AppointmentInput(BaseModel):
    code: UUID4
    day: date
    hours: list[Annotated[int, Field(strict=True, ge=15, le=21)]] = Field(min_length=1, max_length=4)
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    place: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    modality: Literal["inside", "outside"]
    plan: Literal["single", "first", "monthly"]
    payment: Literal["Efectivo", "Transferencia bancaria"]

    @field_validator("hours")
    @classmethod
    def leave_a_break(cls, value: list[int]) -> list[int]:
        hours = sorted(value)
        if any(b - a < 2 for a, b in zip(hours, hours[1:])):
            raise ValueError("Deja una hora libre entre sesiones.")
        return hours


class TrackingInput(BaseModel):
    codes: list[UUID4] = Field(min_length=1, max_length=50)


class Decision(BaseModel):
    action: Literal["approve", "decline", "cancel"]


def now_local() -> datetime:
    return datetime.now(LOCAL_TIME)


def starts_at(day: date, hour: int) -> datetime:
    return datetime.combine(day, time(hour), LOCAL_TIME)


def hours_to_protect(hours: list[int]) -> list[int]:
    return [slot for hour in sorted(hours) for slot in (hour, hour + 1)]


def blocked_hours(connection: Connection, day: date) -> list[int]:
    occupied = set(connection.scalars(select(occupied_hours.c.hour).where(occupied_hours.c.day == day)))
    # A start also needs its following hour free, including before an existing session.
    return [hour for hour in HOURS if hour in occupied or hour + 1 in occupied]


def owner_key() -> str:
    secret = get_settings().booking_owner_key
    return secret.get_secret_value() if secret is not None else ""


def require_owner(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(auth)]) -> None:
    key = owner_key()
    if len(key) < 32:
        raise HTTPException(503, "El acceso de administración todavía no está configurado.")
    supplied = credentials.credentials if credentials else ""
    if not compare_digest(key.encode(), supplied.encode()):
        raise HTTPException(401, "La clave de administración no es válida.", headers={"WWW-Authenticate": "Bearer"})


def digest(code: UUID4) -> str:
    return sha256(code.bytes).hexdigest()


def summary(row, now: datetime) -> dict:
    status = row.status
    if status == "pending" and starts_at(row.day, row.hours[0]) <= now:
        status = "expired"
    return {"id": row.id, "day": row.day, "hours": row.hours, "status": status}


@router.get("/availability")
def availability(day: date) -> dict:
    now = now_local()
    with db_engine().connect() as connection:
        blocked = blocked_hours(connection, day)
    return {
        "blocked": [hour for hour in HOURS if hour in blocked or starts_at(day, hour) <= now],
        "accepting_requests": len(owner_key()) >= 32,
    }


@router.post("")
def create_appointment(body: AppointmentInput) -> dict:
    now = now_local()
    tracking_digest = digest(body.code)
    try:
        with db_engine().begin() as connection:
            existing = connection.execute(select(requests).where(requests.c.tracking_digest == tracking_digest)).first()
            if existing is not None:
                return summary(existing, now)
            if len(owner_key()) < 32:
                raise HTTPException(503, "Las solicitudes en línea todavía no están activas.")
            if starts_at(body.day, body.hours[0]) <= now:
                raise HTTPException(409, "Elige un horario futuro.")
            blocked = blocked_hours(connection, body.day)
            if any(hour in blocked for hour in body.hours):
                raise HTTPException(409, "Un horario ya no está disponible. Vuelve al cotizador para actualizarlo.")
            row = connection.execute(
                insert(requests).values(
                    id=str(uuid4()), tracking_digest=tracking_digest, day=body.day, hours=body.hours,
                    name=body.name, place=body.place, modality=body.modality, plan=body.plan, payment=body.payment,
                    status="pending", created_at=now,
                ).returning(requests)
            ).one()
            return summary(row, now)
    except IntegrityError:
        # A repeated submission can race the first request after a network interruption.
        with db_engine().connect() as connection:
            row = connection.execute(select(requests).where(requests.c.tracking_digest == tracking_digest)).first()
        if row is None:
            raise
        return summary(row, now)


@router.post("/status")
def appointment_status(body: TrackingInput) -> dict:
    now = now_local()
    by_digest = {digest(code): str(code) for code in body.codes}
    with db_engine().connect() as connection:
        rows = connection.execute(select(requests).where(requests.c.tracking_digest.in_(list(by_digest)))).all()
    return {"appointments": [{**summary(row, now), "code": by_digest[row.tracking_digest]} for row in rows]}


@router.get("/owner", dependencies=[Depends(require_owner)])
def owner_appointments() -> dict:
    now = now_local()
    with db_engine().connect() as connection:
        rows = connection.execute(
            select(requests).where(requests.c.day >= now.date(), requests.c.status.in_(("pending", "confirmed")))
            .order_by(requests.c.day, requests.c.created_at)
        ).all()
    return {"appointments": [
        {**summary(row, now), "name": row.name, "place": row.place, "modality": row.modality, "plan": row.plan, "payment": row.payment}
        for row in rows if row.status == "confirmed" or starts_at(row.day, row.hours[0]) > now
    ]}


@router.post("/owner/{appointment_id}", dependencies=[Depends(require_owner)])
def decide_appointment(appointment_id: UUID4, decision: Decision) -> dict:
    now = now_local()
    targets = {"approve": ("pending", "confirmed"), "decline": ("pending", "declined"), "cancel": ("confirmed", "cancelled")}
    previous, next_status = targets[decision.action]
    with db_engine().begin() as connection:
        row = connection.execute(
            select(requests).where(requests.c.id == str(appointment_id)).with_for_update()
        ).first()
        if row is None:
            raise HTTPException(404, "No encontramos la solicitud.")
        if row.status == next_status:
            return summary(row, now)
        if row.status != previous:
            raise HTTPException(409, "El estado de esta cita cambió. Actualiza la lista.")
        if decision.action == "approve":
            if starts_at(row.day, row.hours[0]) <= now:
                raise HTTPException(409, "La solicitud incluye un horario que ya pasó.")
            try:
                # The composite primary key prevents overlap across competing approvals.
                connection.execute(insert(occupied_hours), [
                    {"day": row.day, "hour": hour, "appointment_id": row.id}
                    for hour in hours_to_protect(row.hours)
                ])
            except IntegrityError:
                raise HTTPException(409, "Ya existe una cita o descanso que se cruza con esta solicitud.") from None
        if decision.action == "cancel":
            connection.execute(delete(occupied_hours).where(occupied_hours.c.appointment_id == row.id))
        updated = connection.execute(
            update(requests).where(requests.c.id == row.id).values(status=next_status).returning(requests)
        ).one()
        return summary(updated, now)
