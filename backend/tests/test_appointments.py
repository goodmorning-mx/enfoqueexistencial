import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from secrets import token_urlsafe
from uuid import uuid4

import pytest
from alembic import command
from fastapi.testclient import TestClient
from gm_auth import AuthService, AuthSettings
from gm_auth.models import users
from sqlalchemy import create_engine, func, select

from app import appointments, booking_auth, main
from app.booking_admin import create_owner, set_owner_password
from app.migrations import alembic_config

DAY = "2026-12-01"
TEST_EMAIL = "appointment-owner@example.test"


@pytest.fixture
def booking_setup(monkeypatch, tmp_path):
    # An optional disposable PostgreSQL database exercises concurrent approvals against the real engine.
    override = os.environ.get("TEST_APPOINTMENTS_DATABASE_URL")
    engine = create_engine(override or f"sqlite:///{tmp_path / 'appointments.sqlite'}")
    with engine.begin() as connection:
        command.upgrade(alembic_config(connection), "head")
    monkeypatch.setattr(appointments, "db_engine", lambda: engine)
    monkeypatch.setattr(appointments, "now_local", lambda: datetime(2026, 11, 30, 10, tzinfo=appointments.LOCAL_TIME))
    service = AuthService(engine, AuthSettings(jwt_secret=token_urlsafe(32), issuer="booking-test"))
    for module in (appointments, booking_auth, main):
        monkeypatch.setattr(module, "get_booking_auth", lambda: service)
    yield TestClient(main.create_app()), engine, service
    with engine.begin() as connection:
        command.downgrade(alembic_config(connection), "202607150001")
    engine.dispose()


def sign_in(client, email, password):
    return client.post("/auth/login", json={"email": email, "password": password})


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def booking(booking_setup):
    client, engine, service = booking_setup
    password = token_urlsafe(24)
    create_owner(service, TEST_EMAIL, "Booking fixture", password)
    login = sign_in(client, TEST_EMAIL, password)
    assert login.status_code == 200 and login.headers["Cache-Control"] == "no-store"
    return client, engine, bearer(login.json()["access_token"])


def appointment_data(hours):
    return {
        "code": str(uuid4()), "day": DAY, "hours": hours, "name": "Client Test",
        "place": "Lugar de prueba", "modality": "inside", "plan": "single", "payment": "Efectivo",
    }


def decision(client, appointment_id, action, headers):
    return client.post(f"/appointments/owner/{appointment_id}", json={"action": action}, headers=headers)


def test_tracking_access_approval_rest_and_cancellation(booking):
    client, engine, owner = booking
    body = appointment_data([19, 15])
    created = client.post("/appointments", json=body)
    assert created.status_code == 200
    assert created.headers["Cache-Control"] == "no-store"
    item = created.json()
    assert item["status"] == "pending" and item["hours"] == [15, 19]
    assert client.post("/appointments", json=body).json() == item
    assert client.get("/appointments/owner").status_code == 401
    assert client.post(f"/appointments/owner/{item['id']}", json={"action": "approve"}).status_code == 401
    assert client.get("/appointments/owner", headers=owner).json()["appointments"][0]["name"] == "Client Test"
    unknown = client.post("/appointments/status", json={"codes": [str(uuid4())]})
    assert unknown.json() == {"appointments": []}
    with engine.connect() as connection:
        digest = connection.scalar(select(appointments.requests.c.tracking_digest))
    assert len(digest) == 64 and digest != body["code"]

    availability = f"/appointments/availability?day={DAY}"
    assert client.get(availability).json() == {"blocked": [], "accepting_requests": True}
    assert decision(client, item["id"], "approve", owner).json()["status"] == "confirmed"
    assert client.get(availability).json()["blocked"] == [15, 16, 18, 19, 20]
    assert client.post("/appointments", json=appointment_data([18])).status_code == 409
    tracked = client.post("/appointments/status", json={"codes": [body["code"]]}).json()["appointments"][0]
    assert tracked == {**item, "status": "confirmed", "code": body["code"]}

    assert decision(client, item["id"], "cancel", owner).json()["status"] == "cancelled"
    assert client.get(availability).json()["blocked"] == []


def test_overlaps_are_atomic_including_last_slot(booking):
    client, engine, owner = booking
    first = client.post("/appointments", json=appointment_data([19, 21])).json()
    other = client.post("/appointments", json=appointment_data([15, 20])).json()
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda item: decision(client, item["id"], "approve", owner), [first, other]))
    assert sorted(result.status_code for result in results) == [200, 409]
    winner = results[0].json() if results[0].status_code == 200 else results[1].json()
    with engine.connect() as connection:
        assert connection.scalar(select(func.count()).select_from(appointments.occupied_hours)) == 4
        protected = set(connection.scalars(select(appointments.occupied_hours.c.hour)))
        assert protected == set(appointments.hours_to_protect(winner["hours"]))


def test_input_validation_and_disabled_owner(booking, monkeypatch):
    client, _, owner = booking
    for hours in ([14], [22], [15, 16], [18, 18], [], ["15"], [16.5]):
        assert client.post("/appointments", json=appointment_data(hours)).status_code == 422
    body = appointment_data([21])
    assert client.post("/appointments", json={**body, "day": "2026-11-29"}).status_code == 409
    item = client.post("/appointments", json=body).json()
    assert decision(client, item["id"], "decline", owner).json()["status"] == "declined"
    assert client.get(f"/appointments/availability?day={DAY}").json()["blocked"] == []
    monkeypatch.setattr(appointments, "get_booking_auth", lambda: None)
    monkeypatch.setattr(booking_auth, "get_booking_auth", lambda: None)
    assert client.get("/appointments/owner", headers=owner).status_code == 503
    assert client.post("/appointments", json=appointment_data([19])).status_code == 503
    assert client.get(f"/appointments/availability?day={DAY}").json()["accepting_requests"] is False


def test_dev_frontend_origin_allows_preflight():
    result = TestClient(main.app).options("/appointments", headers={
        "Origin": "https://dev.enfoqueexistencial.goodmorning.mx",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,authorization",
    })
    assert result.status_code == 200
    assert result.headers["access-control-allow-origin"] == "https://dev.enfoqueexistencial.goodmorning.mx"


def test_booking_opens_after_single_owner_and_uses_gm_auth(booking_setup):
    client, engine, service = booking_setup
    availability = f"/appointments/availability?day={DAY}"
    assert client.get(availability).json()["accepting_requests"] is False
    assert client.post("/appointments", json=appointment_data([15])).status_code == 503
    assert sign_in(client, TEST_EMAIL, token_urlsafe(24)).status_code == 401
    assert client.post("/auth/register").status_code == 404
    assert client.post("/auth/password-reset/request").status_code == 404

    password = token_urlsafe(24)
    create_owner(service, TEST_EMAIL, "Booking fixture", password)
    with pytest.raises(ValueError, match="ya existen"):
        create_owner(service, "second-owner@example.test", "Second owner", token_urlsafe(24))
    with engine.connect() as connection:
        assert connection.scalar(select(func.count()).select_from(users)) == 1
        assert connection.scalar(select(users.c.password_hash)) != password

    assert client.get(availability).json()["accepting_requests"] is True
    login = sign_in(client, TEST_EMAIL, password).json()
    assert login["identity"]["permissions"] == ["appointments.manage"]
    assert client.get("/appointments/owner", headers=bearer(login["access_token"])).status_code == 200
    assert client.get("/appointments/owner", headers=bearer(token_urlsafe(24))).status_code == 401
    # An authenticated account in the same organization still cannot access booking records.
    customer_password = token_urlsafe(24)
    service.create_user(email="guest@example.test", name="Guest", password=customer_password,
                        organization_id=booking_auth.OWNER_ORGANIZATION)
    guest = sign_in(client, "guest@example.test", customer_password).json()
    assert client.get("/appointments/owner", headers=bearer(guest["access_token"])).status_code == 403
    assert client.post("/auth/logout", json={"refresh_token": login["refresh_token"]}).status_code == 204
    assert service.refresh(login["refresh_token"]) is None
    replacement = token_urlsafe(24)
    set_owner_password(service, replacement)
    assert sign_in(client, TEST_EMAIL, password).status_code == 401
    assert sign_in(client, TEST_EMAIL, replacement).status_code == 200
