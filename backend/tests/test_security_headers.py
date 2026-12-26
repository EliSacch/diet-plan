import re

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.security_headers import (
    CONTENT_SECURITY_POLICY,
    DOCS_CDN,
    DOCS_CONTENT_SECURITY_POLICY,
    HSTS_VALUE,
    PERMISSIONS_POLICY,
    SecurityHeadersMiddleware,
)
from app.main import app

client = TestClient(app)


def test_api_responses_include_security_headers() -> None:
    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.headers["Content-Security-Policy"] == CONTENT_SECURITY_POLICY
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert response.headers["Permissions-Policy"] == PERMISSIONS_POLICY
    assert "fonts.googleapis.com" not in response.headers["Content-Security-Policy"]
    assert "fonts.gstatic.com" not in response.headers["Content-Security-Policy"]


def _directive(policy: str, name: str) -> list[str]:
    directives = {
        parts[0]: parts[1:] for parts in (item.split() for item in policy.split("; "))
    }
    return directives[name]


@pytest.mark.parametrize("path", ["/docs", "/redoc"])
def test_docs_pages_can_load_their_scripts(path: str) -> None:
    # The app under test runs with DEBUG=true, so the pages exist.
    response = client.get(path)

    assert response.status_code == 200
    policy = response.headers["Content-Security-Policy"]
    assert policy == DOCS_CONTENT_SECURITY_POLICY
    script_sources = _directive(policy, "script-src")
    assert "'unsafe-inline'" in script_sources
    assert DOCS_CDN in script_sources
    assert DOCS_CDN in _directive(policy, "style-src")
    # Fails if a FastAPI upgrade loads the scripts from somewhere else.
    scripts = re.findall(r'<script src="([^"]+)"', response.text)
    assert scripts
    assert all(script.startswith(f"{DOCS_CDN}/") for script in scripts)


@pytest.mark.parametrize("path", ["/openapi.json", "/docs/oauth2-redirect", "/docsx"])
def test_other_paths_keep_the_strict_policy(path: str) -> None:
    policy = client.get(path).headers["Content-Security-Policy"]

    assert policy == CONTENT_SECURITY_POLICY
    assert _directive(policy, "script-src") == ["'self'"]


def test_docs_paths_keep_the_strict_policy_unless_enabled() -> None:
    api = FastAPI(docs_url=None, redoc_url=None)
    api.add_middleware(SecurityHeadersMiddleware)

    for path in ("/docs", "/redoc"):
        response = TestClient(api).get(path)
        assert response.headers["Content-Security-Policy"] == CONTENT_SECURITY_POLICY


def test_hsts_follows_cookie_secure_setting() -> None:
    # Tests set COOKIE_SECURE=true, so the app middleware enables HSTS.
    response = client.get("/api/health")

    assert response.headers["Strict-Transport-Security"] == HSTS_VALUE


def test_hsts_can_be_disabled() -> None:
    api = FastAPI()
    api.add_middleware(SecurityHeadersMiddleware, enable_hsts=False)

    @api.get("/ping")
    def ping() -> dict[str, str]:
        return {"ok": "yes"}

    response = TestClient(api).get("/ping")

    assert "strict-transport-security" not in response.headers
    assert response.headers["X-Content-Type-Options"] == "nosniff"


def test_security_headers_skip_non_http_scopes() -> None:
    calls: list[str] = []

    async def inner(scope: dict, receive, send) -> None:  # type: ignore[no-untyped-def]
        calls.append(scope["type"])

    middleware = SecurityHeadersMiddleware(inner, enable_hsts=False)

    async def run() -> None:
        async def receive() -> dict:
            return {"type": "websocket.connect"}

        async def send(message: dict) -> None:
            return None

        await middleware({"type": "websocket"}, receive, send)

    import asyncio

    asyncio.run(run())
    assert calls == ["websocket"]
