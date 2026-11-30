"""Provision or rotate the one booking administrator from the backend terminal."""

import argparse
import re
import warnings
from getpass import GetPassWarning, getpass

from gm_auth import AuthService
from gm_auth.models import organizations, users
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.booking_auth import MANAGE_APPOINTMENTS, OWNER_ID, OWNER_ORGANIZATION, OWNER_ROLE, get_booking_auth


def create_owner(service: AuthService, email: str, name: str, password: str) -> None:
    try:
        service.create_organization(organization_id=OWNER_ORGANIZATION, slug=OWNER_ORGANIZATION, name="yoexistoCDMX")
    except IntegrityError:
        with service.engine.connect() as connection:
            existing = connection.scalar(select(organizations.c.id).where(organizations.c.id == OWNER_ORGANIZATION))
        if existing is None:
            raise
    try:
        service.create_user(
            user_id=OWNER_ID, email=email, name=name, password=password, organization_id=OWNER_ORGANIZATION,
            roles={OWNER_ROLE}, permissions={MANAGE_APPOINTMENTS},
        )
    except IntegrityError:
        raise ValueError("La cuenta de administración o el correo ya existen. Usa set-password para cambiar la contraseña.") from None


def set_owner_password(service: AuthService, password: str) -> None:
    with service.engine.connect() as connection:
        email = connection.scalar(select(users.c.email).where(users.c.id == OWNER_ID, users.c.is_active.is_(True)))
    if email is None:
        raise ValueError("Primero crea la cuenta de administración activa.")
    token = service.request_password_reset(email)
    if token is None or not service.reset_password(token, password):
        raise ValueError("No pudimos cambiar la contraseña de la cuenta.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create")
    create.add_argument("--email", required=True)
    create.add_argument("--name", required=True)
    commands.add_parser("set-password")
    args = parser.parse_args()
    if args.command == "create":
        args.email = args.email.strip().lower()
        args.name = args.name.strip()
        if len(args.email) > 320 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", args.email):
            parser.error("Ingresa un correo electrónico válido.")
        if not 1 <= len(args.name) <= 255:
            parser.error("El nombre debe tener entre 1 y 255 caracteres.")
    service = get_booking_auth()
    if service is None:
        parser.error("Configura GM_AUTH_JWT_SECRET en este backend antes de continuar.")
    with warnings.catch_warnings():
        warnings.simplefilter("error", GetPassWarning)
        try:
            password = getpass("Contraseña (mínimo 20 caracteres): ")
            repeated = getpass("Repite la contraseña: ")
        except (GetPassWarning, EOFError):
            parser.error("Abre una terminal interactiva que oculte la contraseña.")
    if len(password) < 20 or password != repeated:
        parser.error("Las contraseñas deben coincidir y tener al menos 20 caracteres.")
    try:
        if args.command == "create":
            create_owner(service, args.email, args.name, password)
        else:
            set_owner_password(service, password)
    except ValueError as error:
        parser.error(str(error))
    print("Cuenta de administración lista.")


if __name__ == "__main__":
    main()
