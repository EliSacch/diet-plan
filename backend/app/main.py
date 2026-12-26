from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.body_limit import BodySizeLimitMiddleware
from app.core.config import settings
from app.core.handlers import register_error_handlers
from app.core.security_headers import SecurityHeadersMiddleware
from app.diet.extract import register
from app.diet.plugins.progeo import ProgeoExtractor
from app.frontend import register_frontend
from app.routers.auth import router as auth_router
from app.routers.category_preferences import router as category_preferences_router
from app.routers.custom_options import router as custom_options_router
from app.routers.days import router as days_router
from app.routers.diet_plans import router as diet_plans_router
from app.routers.profile import router as profile_router
from app.routers.sessions import router as sessions_router
from app.routers.weekly_plan import router as weekly_plan_router


@asynccontextmanager
async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
    register(ProgeoExtractor())
    yield


def api_docs_urls(debug: bool) -> tuple[str | None, str | None, str | None]:
    if debug:
        return "/docs", "/redoc", "/openapi.json"
    return None, None, None


_docs_url, _redoc_url, _openapi_url = api_docs_urls(settings.DEBUG)

app = FastAPI(
    title="Diet Plan API",
    description="API for the Diet Plan Application",
    version="1.0.0",
    docs_url=_docs_url,
    redoc_url=_redoc_url,
    openapi_url=_openapi_url,
    lifespan=_lifespan,
)

app.add_middleware(BodySizeLimitMiddleware)
# Both are None unless DEBUG is on, so production keeps the strict policy everywhere.
app.add_middleware(
    SecurityHeadersMiddleware,
    docs_paths=[url for url in (_docs_url, _redoc_url) if url is not None],
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_error_handlers(app)
app.include_router(auth_router)
app.include_router(profile_router)
app.include_router(sessions_router)
app.include_router(diet_plans_router)
app.include_router(days_router)
app.include_router(weekly_plan_router)
app.include_router(custom_options_router)
app.include_router(category_preferences_router)

if __name__ == "__main__":  # pragma: no cover
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)


@app.get("/api/health", include_in_schema=False)
def health() -> dict[str, str]:
    return {"status": "ok"}


register_frontend(app, settings.STATIC_DIR)
