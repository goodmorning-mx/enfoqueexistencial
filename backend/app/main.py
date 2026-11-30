from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.appointments import router as appointments_router
from app.config import get_settings

settings = get_settings()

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
app.include_router(appointments_router)


@app.middleware("http")
async def prevent_appointment_caching(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/appointments"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/health")
def health() -> dict[str, str]:
    return {
        "service": settings.app_name,
        "status": "ok",
        "environment": settings.app_env,
    }


@app.get("/version")
def version() -> dict[str, str]:
    return {
        "service": settings.app_name,
        "environment": settings.app_env,
        "commit_sha": settings.source_commit,
    }
