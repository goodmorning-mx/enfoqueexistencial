from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.appointments import router as appointments_router
from app.booking_auth import create_booking_auth_router, get_booking_auth
from app.config import get_settings

settings = get_settings()


async def prevent_private_response_caching(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith(("/appointments", "/auth/")):
        response.headers["Cache-Control"] = "no-store"
    return response


def health() -> dict[str, str]:
    return {
        "service": settings.app_name,
        "status": "ok",
        "environment": settings.app_env,
    }


def version() -> dict[str, str]:
    return {
        "service": settings.app_name,
        "environment": settings.app_env,
        "commit_sha": settings.source_commit,
    }


def create_app() -> FastAPI:
    app = FastAPI(title=settings.app_name)
    origins = settings.allowed_origins
    if settings.app_env in {"local", "dev"}:
        origins = [*origins, "https://dev.enfoqueexistencial.goodmorning.mx"]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )
    app.middleware("http")(prevent_private_response_caching)
    app.include_router(appointments_router)
    app.include_router(create_booking_auth_router(get_booking_auth()))
    app.get("/health")(health)
    app.get("/version")(version)
    return app


app = create_app()
