import asyncio
import json
from datetime import UTC, datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx
import pymupdf
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.body_limit import BodySizeLimitMiddleware
from app.core.exceptions import AppError
from app.db.session import get_db
from app.diet.extract import extract
from app.diet.limits import MAX_BODY_BYTES, MAX_OPTIONS_PER_CATEGORY, POSTS_PER_HOUR
from app.diet.plugins.progeo import ProgeoExtractor, _Line, _PlanBuilder, _wrapped_name
from app.diet.service import _as_utc, purge_replaced_plans, replace_active_plan
from app.main import app
from app.models.diet import DietOption, DietPlan
from app.models.user import User
from app.schemas.diet_plan import ActiveDietPlan, PlanDocument

UPLOAD_URL = "/api/diet-plans/upload"


def assert_active_without_file(
    body: dict[str, object], document: dict[str, object]
) -> None:
    assert body["days"] == document["days"]
    assert body["source_filename"] is None
    uploaded_at = body["uploaded_at"]
    assert isinstance(uploaded_at, str)
    datetime.fromisoformat(uploaded_at)


def sign_in(client: TestClient) -> None:
    start = client.get("/auth/google", follow_redirects=False)
    state = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    response = client.get(
        "/auth/google/callback",
        params={"code": "code", "state": state},
        follow_redirects=False,
    )
    assert response.status_code == 302


def install_plan(client: TestClient, document: dict[str, object]) -> ActiveDietPlan:
    """Make a document the signed-in user's active plan.

    This does what an upload does after the file is read, without the file and
    without counting toward the hourly limit.
    """
    user_id = client.get("/api/profile").json()["id"]
    database = next(app.dependency_overrides[get_db]())
    stored = replace_active_plan(
        database, user_id, PlanDocument.model_validate(document)
    )
    purge_replaced_plans(user_id)
    return stored


def sample_document() -> dict[str, object]:
    return {
        "days": [
            {
                "day": "Lunedì",
                "meals": [
                    {
                        "meal": "Colazione",
                        "categories": [
                            {
                                "category": "Bevande",
                                "options": [
                                    {
                                        "name": (
                                            "Bevanda a base di avena con "
                                            "calcio e vitamine agg."
                                        ),
                                        "amount": 250,
                                        "unit": "ml",
                                        "position": 0,
                                    }
                                ],
                            },
                            {
                                "category": "Contorni",
                                "options": [
                                    {
                                        "name": "Insalata mista",
                                        "amount": None,
                                        "unit": None,
                                        "position": 0,
                                    }
                                ],
                            },
                        ],
                    },
                    {
                        "meal": "Pranzo",
                        "categories": [
                            {
                                "category": "Primi",
                                "options": [
                                    {
                                        "name": "Pasta",
                                        "amount": 80,
                                        "unit": "g",
                                        "position": 0,
                                    }
                                ],
                            }
                        ],
                    },
                ],
            },
            {
                "day": "Martedì",
                "meals": [
                    {
                        "meal": "Cena",
                        "categories": [
                            {
                                "category": "Secondi",
                                "options": [
                                    {
                                        "name": "Pesce",
                                        "amount": 150,
                                        "unit": "g",
                                        "position": 0,
                                    }
                                ],
                            }
                        ],
                    }
                ],
            },
        ]
    }


def replacement_document() -> dict[str, object]:
    return {
        "days": [
            {
                "day": "Mercoledì",
                "meals": [
                    {
                        "meal": "Colazione",
                        "categories": [
                            {
                                "category": "Bevande",
                                "options": [
                                    {
                                        "name": "Tè",
                                        "amount": 200,
                                        "unit": "ml",
                                        "position": 0,
                                    }
                                ],
                            }
                        ],
                    }
                ],
            }
        ]
    }


def test_a_new_plan_is_stored_and_get_returns_it(
    client: TestClient, database: Session
) -> None:
    sign_in(client)
    payload = sample_document()

    install_plan(client, payload)

    stored = PlanDocument.model_validate(payload).model_dump()
    plans = database.scalars(select(DietPlan)).all()
    assert len(plans) == 1
    plan = plans[0]
    assert plan.is_active is True
    assert plan.source_filename is None
    assert plan.uploaded_at is not None
    assert plan.extracted_json == stored
    options = database.scalars(select(DietOption).order_by(DietOption.id)).all()
    assert len(options) == 4
    side_dish = next(option for option in options if option.category == "Contorni")
    assert side_dish.amount is None
    assert side_dish.unit is None
    assert side_dish.name == "Insalata mista"

    active = client.get("/api/diet-plans/active")

    assert active.status_code == 200
    body = active.json()
    assert_active_without_file(body, payload)
    assert datetime.fromisoformat(str(body["uploaded_at"])) == _as_utc(plan.uploaded_at)
    assert [day["day"] for day in body["days"]] == ["Lunedì", "Martedì"]
    assert [meal["meal"] for meal in body["days"][0]["meals"]] == [
        "Colazione",
        "Pranzo",
    ]
    assert [
        category["category"] for category in body["days"][0]["meals"][0]["categories"]
    ] == ["Bevande", "Contorni"]
    side_dish = body["days"][0]["meals"][0]["categories"][1]["options"][0]
    assert side_dish["amount"] is None
    assert side_dish["unit"] is None


def test_options_store_the_position_of_their_day(
    client: TestClient, database: Session
) -> None:
    sign_in(client)

    install_plan(client, sample_document())

    rows = database.execute(
        select(DietOption.day_index, DietOption.day).order_by(DietOption.id)
    ).all()
    assert [tuple(row) for row in rows] == [
        (0, "Lunedì"),
        (0, "Lunedì"),
        (0, "Lunedì"),
        (1, "Martedì"),
    ]


def test_days_with_the_same_name_share_a_position(
    client: TestClient, database: Session
) -> None:
    sign_in(client)
    monday, tuesday = sample_document()["days"]  # type: ignore[misc]
    monday_dinner = {**tuesday, "day": "Lunedì"}

    stored = install_plan(client, {"days": [monday, monday_dinner, tuesday]})

    assert [day.day for day in stored.days] == ["Lunedì", "Martedì"]
    assert [meal.meal for meal in stored.days[0].meals] == [
        "Colazione",
        "Pranzo",
        "Cena",
    ]
    positions = database.execute(
        select(DietOption.day_index, DietOption.day).distinct()
    ).all()
    assert {tuple(row) for row in positions} == {(0, "Lunedì"), (1, "Martedì")}


def test_a_second_plan_leaves_one_active_plan(
    client: TestClient, database: Session
) -> None:
    sign_in(client)
    install_plan(client, sample_document())

    install_plan(client, replacement_document())

    database.expire_all()
    plans = database.scalars(select(DietPlan).order_by(DietPlan.id)).all()
    assert [plan.is_active for plan in plans] == [False, True]
    assert_active_without_file(
        client.get("/api/diet-plans/active").json(), replacement_document()
    )


def test_failed_replace_keeps_the_previous_plan(
    client: TestClient, database: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client)
    payload = sample_document()
    install_plan(client, payload)

    def fail_commit(self: Session) -> None:
        raise RuntimeError("commit failed")

    monkeypatch.setattr(Session, "commit", fail_commit)
    with pytest.raises(RuntimeError, match="commit failed"):
        install_plan(client, replacement_document())

    database.expire_all()
    plans = database.scalars(select(DietPlan).order_by(DietPlan.id)).all()
    assert len(plans) == 1
    assert plans[0].is_active is True
    assert plans[0].extracted_json == PlanDocument.model_validate(payload).model_dump()


def test_as_utc_normalizes_naive_and_aware_values() -> None:
    # SQLite returns naive datetimes, so this case has to stay timezone-unaware.
    naive = datetime(2026, 3, 15, 9, 5)  # noqa: DTZ001
    assert _as_utc(naive) == datetime(2026, 3, 15, 9, 5, tzinfo=UTC)
    offset = datetime(2026, 3, 15, 11, 5, tzinfo=timezone(timedelta(hours=2)))
    assert _as_utc(offset) == datetime(2026, 3, 15, 9, 5, tzinfo=UTC)


def test_get_active_without_a_plan_is_not_found(client: TestClient) -> None:
    sign_in(client)

    response = client.get("/api/diet-plans/active")

    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "NOT_FOUND"


def test_diet_plan_routes_require_a_session(
    client: TestClient, database: Session
) -> None:
    uploaded = _upload(client, _plan_pdf("Tè"))
    active = client.get("/api/diet-plans/active")

    assert uploaded.status_code == 401
    assert uploaded.json()["code"] == "UNAUTHORIZED"
    assert active.status_code == 401
    assert active.json()["code"] == "UNAUTHORIZED"
    assert database.scalars(select(DietPlan)).all() == []


def test_the_json_route_is_gone(client: TestClient) -> None:
    sign_in(client)

    response = client.post("/api/diet-plans", json=sample_document())

    assert response.status_code == 404
    assert response.json()["code"] == "NOT_FOUND"
    assert client.get("/api/diet-plans/active").status_code == 404


def test_partial_unique_index_allows_one_active_plan_per_user(
    database: Session,
) -> None:
    ada = User(email="ada@example.com")
    grace = User(email="grace@example.com")
    database.add_all([ada, grace])
    database.flush()
    database.add(_plan(ada.id, active=True))
    database.commit()

    database.add(_plan(ada.id, active=False))
    database.commit()
    database.add(_plan(grace.id, active=True))
    database.commit()

    database.add(_plan(ada.id, active=True))
    with pytest.raises(IntegrityError):
        database.commit()
    database.rollback()


def _plan(user_id: int, *, active: bool) -> DietPlan:
    return DietPlan(
        user_id=user_id,
        uploaded_at=sample_uploaded_at(),
        source_filename=None,
        is_active=active,
        extracted_json={"days": []},
    )


def sample_uploaded_at() -> datetime:
    return datetime(2026, 10, 3, tzinfo=UTC)


def one_option(name: str, amount: float | None = 1) -> dict[str, object]:
    return {
        "days": [
            {
                "day": "Lunedì",
                "meals": [
                    {
                        "meal": "Colazione",
                        "categories": [
                            {
                                "category": "Bevande",
                                "options": [
                                    {
                                        "name": name,
                                        "amount": amount,
                                        "unit": "ml",
                                        "position": 0,
                                    }
                                ],
                            }
                        ],
                    }
                ],
            }
        ]
    }


def many_options(count: int) -> dict[str, object]:
    categories: list[dict[str, object]] = []
    remaining = count
    while remaining:
        size = min(MAX_OPTIONS_PER_CATEGORY, remaining)
        categories.append(
            {
                "category": f"C{len(categories)}",
                "options": [
                    {
                        "name": f"Food {len(categories)}-{index}",
                        "amount": 1,
                        "unit": "g",
                        "position": index,
                    }
                    for index in range(size)
                ],
            }
        )
        remaining -= size
    meals: list[dict[str, object]] = []
    while categories:
        meals.append({"meal": f"M{len(meals)}", "categories": categories[:20]})
        categories = categories[20:]
    days: list[dict[str, object]] = []
    while meals:
        days.append({"day": f"D{len(days)}", "meals": meals[:8]})
        meals = meals[8:]
    return {"days": days}


def test_plan_document_rejects_values_outside_the_limits() -> None:
    long_name = one_option("n" * 301)
    zero_amount = one_option("Tè", amount=0)
    too_many = many_options(2_001)

    too_many_in_one_category = {
        "days": [
            {
                "day": "Lunedì",
                "meals": [
                    {
                        "meal": "Colazione",
                        "categories": [
                            {
                                "category": "Pane",
                                "options": [
                                    {
                                        "name": f"Toast {index}",
                                        "amount": 30,
                                        "unit": "g",
                                        "position": index,
                                    }
                                    for index in range(MAX_OPTIONS_PER_CATEGORY + 1)
                                ],
                            }
                        ],
                    }
                ],
            }
        ]
    }

    for payload in (long_name, zero_amount, too_many, too_many_in_one_category):
        with pytest.raises(ValidationError):
            PlanDocument.model_validate(payload)

    PlanDocument.model_validate(many_options(2_000))


def test_plan_document_accepts_a_category_longer_than_the_old_cap(
    client: TestClient, database: Session
) -> None:
    sign_in(client)

    stored = install_plan(client, many_options(151))

    options = stored.days[0].meals[0].categories[0].options
    assert len(options) == 151
    assert options[0].name == "Food 0-0"
    assert options[-1].position == 150
    database.expire_all()
    assert len(database.scalars(select(DietOption)).all()) == 151


def test_upload_body_over_one_megabyte_is_rejected(client: TestClient) -> None:
    response = _upload(client, b"x" * (MAX_BODY_BYTES + 1))

    assert response.status_code == 413
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "PAYLOAD_TOO_LARGE"
    assert response.json()["detail"] == "The request body is larger than 1 MB."


def test_chunked_body_over_the_limit_is_rejected_without_content_length() -> None:
    async def exercise(method: str) -> None:
        chunks = [
            {"type": "http.request", "body": b"12345", "more_body": True},
            {"type": "http.request", "body": b"67890", "more_body": False},
        ]
        messages: list[dict] = []
        called = False

        async def downstream(scope: dict, receive, send) -> None:  # type: ignore[no-untyped-def]
            nonlocal called
            called = True

        async def receive() -> dict:
            return chunks.pop(0)

        async def send(message: dict) -> None:
            messages.append(message)

        await BodySizeLimitMiddleware(downstream, max_bytes=8)(
            {"type": "http", "method": method},
            receive,
            send,
        )
        assert called is False
        body = json.loads(messages[1]["body"])
        assert body["code"] == "PAYLOAD_TOO_LARGE"

    for method in ("POST", "PUT", "PATCH"):
        asyncio.run(exercise(method))


def test_body_limit_stops_when_the_stream_is_not_a_request() -> None:
    async def exercise() -> None:
        called = False

        async def downstream(scope: dict, receive, send) -> None:  # type: ignore[no-untyped-def]
            nonlocal called
            called = True

        async def receive() -> dict:
            return {"type": "http.disconnect"}

        async def send(message: dict) -> None:
            raise AssertionError(message)

        await BodySizeLimitMiddleware(downstream)(
            {"type": "http", "method": "POST"},
            receive,
            send,
        )
        assert called is False

    asyncio.run(exercise())


def test_replay_reads_the_original_stream_after_the_body() -> None:
    async def exercise() -> None:
        messages = [
            {"type": "http.request", "body": b"hi", "more_body": False},
            {"type": "http.disconnect"},
        ]
        seen: list[dict] = []

        async def downstream(scope: dict, receive, send) -> None:  # type: ignore[no-untyped-def]
            seen.append(await receive())
            seen.append(await receive())

        async def receive() -> dict:
            return messages.pop(0)

        async def send(message: dict) -> None:
            return None

        await BodySizeLimitMiddleware(downstream, max_bytes=8)(
            {"type": "http", "method": "POST"},
            receive,
            send,
        )
        assert seen == [
            {"type": "http.request", "body": b"hi", "more_body": False},
            {"type": "http.disconnect"},
        ]

    asyncio.run(exercise())


def test_upload_past_the_hourly_limit_is_rate_limited(
    client: TestClient,
    database: Session,
    caplog: pytest.LogCaptureFixture,
) -> None:
    sign_in(client)
    for index in range(POSTS_PER_HOUR):
        assert _upload(client, _plan_pdf(f"Item {index}")).status_code == 201

    with caplog.at_level("WARNING", logger="app.security"):
        rejected = _upload(client, _plan_pdf("Over the limit"))

    assert rejected.status_code == 429
    assert rejected.json()["code"] == "RATE_LIMITED"
    assert rejected.json()["detail"] == (
        "Too many diet plans were posted. Try again later."
    )
    assert any(
        "security_event=app_error" in record.getMessage()
        and "code=RATE_LIMITED" in record.getMessage()
        and "user_id=" in record.getMessage()
        and f"path={UPLOAD_URL}" in record.getMessage()
        for record in caplog.records
    )
    active = client.get("/api/diet-plans/active")
    assert active.status_code == 200
    assert (
        active.json()["days"][0]["meals"][0]["categories"][0]["options"][0]["name"]
        == f"Item {POSTS_PER_HOUR - 1}"
    )
    database.expire_all()
    names = database.scalars(select(DietOption.name)).all()
    assert "Over the limit" not in names


def test_purge_keeps_the_previous_plan_and_clears_older_options(
    client: TestClient, database: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.diet.rate_limit.POSTS_PER_HOUR", 4)
    sign_in(client)
    for index in range(4):
        assert _upload(client, _plan_pdf(f"Plan {index}")).status_code == 201

    database.expire_all()
    plans = database.scalars(select(DietPlan).order_by(DietPlan.id)).all()
    assert [plan.is_active for plan in plans] == [False, False, False, True]
    assert [plan.extracted_json == {} for plan in plans] == [True, True, False, False]
    option_plan_ids = set(database.scalars(select(DietOption.diet_plan_id)).all())
    assert option_plan_ids == {plans[2].id, plans[3].id}

    user = database.scalar(select(User).where(User.email == "ada@example.com"))
    assert user is not None
    purge_replaced_plans(user.id)
    database.expire_all()
    again = database.scalars(select(DietPlan).order_by(DietPlan.id)).all()
    assert [(plan.id, plan.is_active, plan.extracted_json) for plan in again] == [
        (plan.id, plan.is_active, plan.extracted_json) for plan in plans
    ]
    assert (
        set(database.scalars(select(DietOption.diet_plan_id)).all()) == option_plan_ids
    )


def test_failed_purge_keeps_older_plan_options(
    client: TestClient,
    database: Session,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    sign_in(client)
    user = database.scalar(select(User).where(User.email == "ada@example.com"))
    assert user is not None
    older = DietPlan(
        user_id=user.id,
        uploaded_at=datetime(2026, 1, 1, tzinfo=UTC),
        source_filename=None,
        is_active=False,
        extracted_json={"days": [{"day": "Old"}]},
    )
    previous = DietPlan(
        user_id=user.id,
        uploaded_at=datetime(2026, 2, 1, tzinfo=UTC),
        source_filename=None,
        is_active=False,
        extracted_json={"days": [{"day": "Previous"}]},
    )
    database.add_all([older, previous])
    database.flush()
    database.add(
        DietOption(
            diet_plan_id=older.id,
            day_index=0,
            day="Lunedì",
            meal="Colazione",
            category="Bevande",
            name="Older",
            amount=1,
            unit="ml",
            position=0,
        )
    )
    database.commit()

    def fail_commit(self: Session) -> None:
        raise RuntimeError("commit failed")

    monkeypatch.setattr(Session, "commit", fail_commit)
    with caplog.at_level("ERROR"):
        purge_replaced_plans(user.id)

    assert "Could not purge replaced diet plans" in caplog.text
    database.expire_all()
    stored = database.get(DietPlan, older.id)
    assert stored is not None
    assert stored.extracted_json == {"days": [{"day": "Old"}]}
    assert database.scalars(select(DietOption.name)).all() == ["Older"]


def test_upload_reads_the_september_plan(client: TestClient, database: Session) -> None:
    sign_in(client)
    pdf = Path(__file__).parent / "fixtures" / "progeo-september.pdf"

    with pdf.open("rb") as handle:
        uploaded = client.post(
            UPLOAD_URL,
            files={"file": (pdf.name, handle, "application/pdf")},
        )

    assert uploaded.status_code == 201
    body = uploaded.json()
    assert [day["day"] for day in body["days"]] == [
        "Lunedì",
        "Martedì",
        "Mercoledì",
        "Giovedì",
        "Venerdì",
        "Sabato",
        "Domenica",
    ]
    options = [
        option
        for day in body["days"]
        for meal in day["meals"]
        for category in meal["categories"]
        for option in category["options"]
    ]
    assert len(options) == 1_064
    oat = next(
        option
        for option in options
        if option["name"] == "Bevanda a base di avena con calcio e vitamine agg."
    )
    assert oat["amount"] == 500
    assert oat["unit"] == "g"
    plan = database.scalars(select(DietPlan).where(DietPlan.is_active.is_(True))).one()
    assert plan.source_filename == pdf.name
    active = client.get("/api/diet-plans/active")
    assert active.status_code == 200
    active_body = active.json()
    assert active_body["source_filename"] == pdf.name
    assert datetime.fromisoformat(active_body["uploaded_at"]) == _as_utc(
        plan.uploaded_at
    )


def _pdf(
    texts: list[tuple[str, float, float, tuple[float, float, float]]],
    *,
    image: bool = False,
) -> bytes:
    document = pymupdf.open()
    page = document.new_page(width=595, height=842)
    if image:
        pixmap = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 4, 4), 1)
        page.insert_image(pymupdf.Rect(20, 20, 40, 40), pixmap=pixmap)
    for text, x, y, color in texts:
        page.insert_text((x, y), text, fontsize=11, color=color)
    payload = document.tobytes()
    document.close()
    return payload


_BLUE = (0.392, 0.58, 0.929)
_WHITE = (1.0, 1.0, 1.0)
_GREEN = (0.0, 0.502, 0.0)
_BLACK = (0.0, 0.0, 0.0)


def _plan_pdf(name: str) -> bytes:
    """A readable diet plan with one option."""
    return _pdf(
        [
            ("Piano alimentare - Lunedì", 180, 80, _BLUE),
            ("COLAZIONE", 120, 160, _WHITE),
            ("Bevande", 100, 190, _GREEN),
            (name, 40, 220, _BLACK),
        ]
    )


def _upload(client: TestClient, payload: bytes) -> httpx.Response:
    return client.post(
        UPLOAD_URL, files={"file": ("plan.pdf", payload, "application/pdf")}
    )


def test_extract_requires_a_registered_extractor(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("app.diet.extract._extractor", None)

    with pytest.raises(AppError) as raised:
        extract(BytesIO(b""))

    assert raised.value.status_code == 500
    assert raised.value.code == "INTERNAL_ERROR"


def test_upload_rejects_a_file_that_is_not_a_pdf(
    client: TestClient, database: Session
) -> None:
    sign_in(client)
    install_plan(client, sample_document())

    rejected = client.post(
        UPLOAD_URL,
        files={"file": ("notes.txt", b"not a pdf", "text/plain")},
    )

    assert rejected.status_code == 422
    assert rejected.headers["content-type"].startswith("application/problem+json")
    assert rejected.json()["code"] == "VALIDATION_ERROR"
    assert_active_without_file(
        client.get("/api/diet-plans/active").json(), sample_document()
    )
    database.expire_all()
    assert database.scalars(select(DietPlan)).one().source_filename is None


def test_upload_rejects_a_pdf_that_is_not_a_diet_plan(
    client: TestClient, database: Session
) -> None:
    sign_in(client)
    install_plan(client, sample_document())

    rejected = _upload(client, _pdf([("Hello", 72, 72, _BLACK)]))

    assert rejected.status_code == 422
    assert rejected.json()["code"] == "VALIDATION_ERROR"
    assert_active_without_file(
        client.get("/api/diet-plans/active").json(), sample_document()
    )
    database.expire_all()
    plans = database.scalars(select(DietPlan)).all()
    assert len(plans) == 1
    assert plans[0].is_active is True


def test_failed_uploads_count_toward_the_hourly_limit(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.diet.rate_limit.POSTS_PER_HOUR", 2)
    sign_in(client)
    unreadable = _pdf([("Hello", 72, 72, _BLACK)])

    for _ in range(2):
        assert _upload(client, unreadable).status_code == 422

    limited = _upload(client, _plan_pdf("Should not store"))

    assert limited.status_code == 429
    assert limited.json()["code"] == "RATE_LIMITED"
    assert client.get("/api/diet-plans/active").status_code == 404


def test_progeo_skips_chrome_and_keeps_a_wide_wrap_apart() -> None:
    payload = _pdf(
        [
            ("Piano alimentare - Lunedì", 180, 80, _BLUE),
            ("Contorni", 100, 120, _GREEN),
            ("COLAZIONE", 120, 160, _WHITE),
            ("Bevande", 100, 190, _GREEN),
            ("Tè", 40, 220, _BLACK),
            ("a piacere", 250, 220, _BLACK),
            ("Primo", 40, 260, _BLACK),
            ("g 10", 250, 290, _BLACK),
            ("secondo", 40, 330, _BLACK),
        ],
        image=True,
    )

    document = ProgeoExtractor().extract(BytesIO(payload))

    assert [day.day for day in document.days] == ["Lunedì"]
    assert [meal.meal for meal in document.days[0].meals] == ["COLAZIONE"]
    category = document.days[0].meals[0].categories[0]
    assert category.category == "Bevande"
    assert [
        (option.name, option.amount, option.unit, option.position)
        for option in category.options
    ] == [
        ("Tè", None, None, 0),
        ("Primo", None, None, 1),
        ("secondo", None, None, 2),
    ]


def test_progeo_rejects_a_category_past_the_option_cap() -> None:
    builder = _PlanBuilder()
    builder.ensure_day("Lunedì")
    builder.start_meal("COLAZIONE")
    builder.start_category("Pane")
    for index in range(MAX_OPTIONS_PER_CATEGORY + 1):
        builder.add_option(f"Toast {index}", "g 30")

    with pytest.raises(AppError) as raised:
        builder.document()

    assert raised.value.status_code == 422
    assert raised.value.code == "VALIDATION_ERROR"


def test_progeo_ignores_structure_that_has_no_day_or_category() -> None:
    builder = _PlanBuilder()
    builder.start_meal("COLAZIONE")
    builder.start_category("...continua Contorni")
    builder.add_option("Pasta", "g 80")

    assert builder.days == []
    with pytest.raises(AppError) as raised:
        builder.document()
    assert raised.value.status_code == 422
    assert raised.value.code == "VALIDATION_ERROR"

    builder.ensure_day("Lunedì")
    builder.start_meal("CENA")
    builder.start_category("...continua")
    builder.add_option("", "g 80")
    assert builder.category is None
    assert builder.meal is not None
    assert builder.meal.categories == []


def test_wrapped_name_rejects_an_amount_outside_the_two_lines() -> None:
    lines = [
        _Line(30, "name", "Bevanda a base di avena con calcio"),
        _Line(10, "amount", "g 500"),
        _Line(40, "name", "e vitamine agg."),
    ]

    assert _wrapped_name(lines, 0) is None


def test_openapi_documents_the_upload_limits(client: TestClient) -> None:
    schema = client.get("/openapi.json").json()
    operation = schema["paths"][UPLOAD_URL]["post"]

    assert "/api/diet-plans" not in schema["paths"]
    assert "1 MB" in operation["description"]
    assert "3 times per hour" in operation["description"]
    for status, code in (("413", "PAYLOAD_TOO_LARGE"), ("429", "RATE_LIMITED")):
        example = operation["responses"][status]["content"]["application/problem+json"][
            "example"
        ]
        assert example["code"] == code
