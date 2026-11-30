"""GM Auth integration for the single owner of the appointment calendar."""

from functools import lru_cache
from typing import Annotated
from uuid import NAMESPACE_URL, uuid5

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from gm_auth import AuthService, AuthSettings, create_auth_router
from gm_auth.dependencies import bearer, current_identity
from gm_auth.models import memberships, users
from sqlalchemy import select
from sqlalchemy.engine import Connection

from app.config import get_settings
from app.database import get_database_engine

OWNER_ORGANIZATION = "enfoqueexistencial"
OWNER_ID = str(uuid5(NAMESPACE_URL, "https://yoexisto.mx/mis-citas/owner"))
OWNER_ROLE = "admin"
MANAGE_APPOINTMENTS = "appointments.manage"


@lru_cache(maxsize=1)
def get_booking_auth() -> AuthService | None:
    settings = get_settings()
    secret = settings.gm_auth_jwt_secret
    if secret is None or len(secret.get_secret_value()) < 32:
        return None
    return AuthService(
        get_database_engine(),
        AuthSettings(jwt_secret=secret.get_secret_value(), issuer=f"yoexisto-booking-{settings.app_env}", refresh_days=1),
    )


def active_owner(connection: Connection) -> bool:
    row = connection.execute(
        select(memberships.c.roles, memberships.c.permissions)
        .join(users, memberships.c.user_id == users.c.id)
        .where(
            memberships.c.user_id == OWNER_ID,
            memberships.c.organization_id == OWNER_ORGANIZATION,
            users.c.is_active.is_(True),
        )
    ).first()
    return bool(row and OWNER_ROLE in row.roles and MANAGE_APPOINTMENTS in row.permissions)


def require_owner(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> None:
    service = get_booking_auth()
    if service is None:
        raise HTTPException(503, "El acceso de administración todavía no está configurado.")
    identity = current_identity(service, credentials)
    if (identity.user_id != OWNER_ID or identity.organization_id != OWNER_ORGANIZATION
            or OWNER_ROLE not in identity.roles or MANAGE_APPOINTMENTS not in identity.permissions):
        raise HTTPException(403, "Esta cuenta no puede administrar las citas.")
    with service.engine.connect() as connection:
        if not active_owner(connection):
            raise HTTPException(403, "Esta cuenta no puede administrar las citas.")


def create_booking_auth_router(service: AuthService | None) -> APIRouter:
    if service is None:
        return APIRouter()
    router = create_auth_router(service)
    # Only expose the endpoints used by the owner panel. Provisioning and password recovery use the CLI.
    router.routes[:] = [
        route for route in router.routes if route.path in {"/auth/login", "/auth/logout", "/auth/me"}
    ]
    return router
