from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api_keys import ApiKeyUnavailableError
from app.config import get_settings
from app.layout import LayoutError
from app.logging_setup import hide_in_logs, setup_logging
from app.routers import (
    ai,
    app_settings,
    assets,
    beats,
    health,
    jobs,
    layouts,
    movies,
    narrations,
    notifications,
    projects,
    saved_scripts,
    scripts,
    videos,
    youtube,
)
from app.services.asset import AssetError
from app.services.beat import BeatError
from app.services.movie import MovieError
from app.services.narration import NarrationError
from app.services.project import ProjectConflictError, ProjectError
from app.services.trash import AlreadyExistsError
from app.youtube import YoutubeError

settings = get_settings()
setup_logging(settings.log_level)
# backend/.env のAPIキーは、使う前から伏せ字の対象にしておく
hide_in_logs(settings.openai_api_key.get_secret_value().strip())
hide_in_logs(settings.gemini_api_key.get_secret_value().strip())

app = FastAPI(title="ShortMovieCreater API")

app.include_router(health.router)
app.include_router(app_settings.router)
app.include_router(ai.router)
app.include_router(assets.router)
app.include_router(youtube.router)
app.include_router(scripts.router)
app.include_router(saved_scripts.router)
app.include_router(layouts.router)
app.include_router(movies.router)
app.include_router(narrations.router)
app.include_router(videos.router)
app.include_router(projects.router)
app.include_router(beats.router)
app.include_router(jobs.router)
app.include_router(notifications.router)


@app.exception_handler(ApiKeyUnavailableError)
def api_key_unavailable(_: Request, exc: ApiKeyUnavailableError) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.exception_handler(AssetError)
def asset_error(_: Request, exc: AssetError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(AlreadyExistsError)
def already_exists(_: Request, exc: AlreadyExistsError) -> JSONResponse:
    return JSONResponse(status_code=409, content={"detail": str(exc)})


@app.exception_handler(YoutubeError)
def youtube_error(_: Request, exc: YoutubeError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(LayoutError)
def layout_error(_: Request, exc: LayoutError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(MovieError)
def movie_error(_: Request, exc: MovieError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(NarrationError)
def narration_error(_: Request, exc: NarrationError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(BeatError)
def beat_error(_: Request, exc: BeatError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(ProjectError)
def project_error(_: Request, exc: ProjectError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(ProjectConflictError)
def project_conflict(_: Request, exc: ProjectConflictError) -> JSONResponse:
    return JSONResponse(status_code=409, content={"detail": str(exc)})
