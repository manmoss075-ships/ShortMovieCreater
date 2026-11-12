from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api_keys import ApiKeyUnavailableError
from app.config import get_settings
from app.llm import VideoGenerationError
from app.logging_setup import hide_in_logs, setup_logging
from app.routers import health, scripts, videos

settings = get_settings()
setup_logging(settings.log_level)
# backend/.env のAPIキーは、使う前から伏せ字の対象にしておく
hide_in_logs(settings.openai_api_key.get_secret_value().strip())
hide_in_logs(settings.gemini_api_key.get_secret_value().strip())

app = FastAPI(title="ShortMovieCreater API")

app.include_router(health.router)
app.include_router(scripts.router)
app.include_router(videos.router)


@app.exception_handler(ApiKeyUnavailableError)
def api_key_unavailable(_: Request, exc: ApiKeyUnavailableError) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.exception_handler(VideoGenerationError)
def video_generation_failed(_: Request, exc: VideoGenerationError) -> JSONResponse:
    return JSONResponse(status_code=502, content={"detail": str(exc)})
