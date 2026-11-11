from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api_keys import ApiKeyUnavailableError
from app.routers import health, scripts

app = FastAPI(title="ShortMovieCreater API")

app.include_router(health.router)
app.include_router(scripts.router)


@app.exception_handler(ApiKeyUnavailableError)
def api_key_unavailable(_: Request, exc: ApiKeyUnavailableError) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": str(exc)})
