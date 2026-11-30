import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from uuid import uuid4

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select

from app import appointments
from app.main import app
from app.migrations import alembic_config

DAY = "2026-12-01"
TEST_KEY = "test-owner-key-" * 3


@pytest.fixture
def booking(monkeypatch, tmp_path):
    # An optional disposable PostgreSQL database exercises concurrent approvals against the real engine.
    override = os.environ.get("TEST_APPOINTMENTS_DATABASE_URL")
    engine = create_engine(override or f"sqlite:///{tmp_path / 'appointments.sqlite'}")
    with engine.begin() as connection:
        command.upgrade(alembic_config(connection), "head")
    monkeypatch.setattr(appointments, "db_engine", lambda: engine)
    monkeypatch.setattr(appointments, "now_local", lambda: datetime(2026, 11, 30, 10, tzinfo=appointments.LOCAL_TIME))
    monkeypatch.setattr(appointments, "owner_key", lambda: TEST_KEY)
    yield TestClient(app), engine
    with engine.begin() as connection:
        command.downgrade(alembic_config(connection), "202607150001")
    engine.dispose()


def appointment_data(hours):
    return {
        "code": str(uuid4()), "day": DAY, "hours": hours, "name": "Client Test",
        "place": "Lugar de prueba", "modality": "inside", "plan": "single", "payment": "Efectivo",
    }


def owner():
    return {"Authorization": f"Bearer {TEST_KEY}"}


def decision(client, appointment_id, action):
    return client.post(f"/appointments/owner/{appointment_id}", json={"action": action}, headers=owner())


def test_tracking_access_approval_rest_and_cancellation(booking):
    client, engine = booking
    body = appointment_data([19, 15])
    created = client.post("/appointments", json=body)
    assert created.status_code == 200
    assert created.headers["Cache-Control"] == "no-store"
    item = created.json()
    assert item["status"] == "pending" and item["hours"] == [15, 19]
    assert client.post("/appointments", json=body).json() == item
    assert client.get("/appointments/owner").status_code == 401
    assert client.post(f"/appointments/owner/{item['id']}", json={"action": "approve"}).status_code == 401
    assert client.get("/appointments/owner", headers=owner()).json()["appointments"][0]["name"] == "Client Test"
    unknown = client.post("/appointments/status", json={"codes": [str(uuid4())]})
    assert unknown.json() == {"appointments": []}
    with engine.connect() as connection:
        digest = connection.scalar(select(appointments.requests.c.tracking_digest))
    assert len(digest) == 64 and digest != body["code"]

    availability = f"/appointments/availability?day={DAY}"
    assert client.get(availability).json() == {"blocked": [], "accepting_requests": True}
    assert decision(client, item["id"], "approve").json()["status"] == "confirmed"
    assert client.get(availability).json()["blocked"] == [15, 16, 18, 19, 20]
    assert client.post("/appointments", json=appointment_data([18])).status_code == 409
    tracked = client.post("/appointments/status", json={"codes": [body["code"]]}).json()["appointments"][0]
    assert tracked == {**item, "status": "confirmed", "code": body["code"]}

    assert decision(client, item["id"], "cancel").json()["status"] == "cancelled"
    assert client.get(availability).json()["blocked"] == []


def test_overlaps_are_atomic_including_last_slot(booking):
    client, engine = booking
    first = client.post("/appointments", json=appointment_data([19, 21])).json()
    other = client.post("/appointments", json=appointment_data([15, 20])).json()
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda item: decision(client, item["id"], "approve"), [first, other]))
    assert sorted(result.status_code for result in results) == [200, 409]
    winner = results[0].json() if results[0].status_code == 200 else results[1].json()
    with engine.connect() as connection:
        assert connection.scalar(select(func.count()).select_from(appointments.occupied_hours)) == 4
        protected = set(connection.scalars(select(appointments.occupied_hours.c.hour)))
        assert protected == set(appointments.hours_to_protect(winner["hours"]))


def test_input_validation_and_disabled_owner(booking, monkeypatch):
    client, _ = booking
    for hours in ([14], [22], [15, 16], [18, 18], [], ["15"], [16.5]):
        assert client.post("/appointments", json=appointment_data(hours)).status_code == 422
    body = appointment_data([21])
    assert client.post("/appointments", json={**body, "day": "2026-11-29"}).status_code == 409
    item = client.post("/appointments", json=body).json()
    assert decision(client, item["id"], "decline").json()["status"] == "declined"
    assert client.get(f"/appointments/availability?day={DAY}").json()["blocked"] == []
    monkeypatch.setattr(appointments, "owner_key", lambda: "")
    assert client.get("/appointments/owner", headers=owner()).status_code == 503
    assert client.post("/appointments", json=appointment_data([19])).status_code == 503
    assert client.get(f"/appointments/availability?day={DAY}").json()["accepting_requests"] is False


def test_dev_frontend_origin_allows_preflight():
    result = TestClient(app).options("/appointments", headers={
        "Origin": "https://dev.enfoqueexistencial.goodmorning.mx",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,authorization",
    })
    assert result.status_code == 200
    assert result.headers["access-control-allow-origin"] == "https://dev.enfoqueexistencial.goodmorning.mx"
