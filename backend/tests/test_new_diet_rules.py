"""What dates and the weekly plan show after a new diet is uploaded."""

from copy import deepcopy
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.diet.service import replace_active_plan
from app.models.custom_option import CustomOption
from app.models.day import DayOverride, WeeklyDefault
from app.models.diet import DietPlan
from app.models.user import User
from app.schemas.diet_plan import PlanDocument
from app.weekly_plan import service
from tests.test_diet_plans import sample_document, sign_in

# All in the past, so saves made through the API always come after the upload.
OLD_SAVE = datetime(2026, 11, 2, 9, 0, tzinfo=UTC)
UPLOAD = datetime(2026, 11, 16, 12, 0, tzinfo=UTC)
WEEKLY_START = date(2026, 11, 2)
BEFORE = date(2026, 11, 9)
UPLOAD_DAY = date(2026, 11, 16)
AFTER = date(2026, 11, 23)
TUESDAY_BEFORE = date(2026, 11, 10)
TUESDAY_AFTER = date(2026, 11, 17)

PRIMI = ("Pranzo", "Primi")
SALADS = ("Colazione", "Contorni")
MAINS = ("Pranzo", "Secondi")
DINNER = ("Cena", "Secondi")

PASTA = {"name": "Pasta", "amount": 80, "unit": "g"}
NEW_PASTA = {"name": "Pasta", "amount": 100, "unit": "g"}
SALAD = {"name": "Insalata mista", "amount": None, "unit": None}
FISH = {"name": "Pesce", "amount": 150, "unit": "g"}


def new_diet() -> dict[str, object]:
    """Monday: more pasta, no Contorni, and a new Secondi. No Tuesday."""
    document = deepcopy(sample_document())
    monday = document["days"][0]  # type: ignore[index]
    breakfast, lunch = monday["meals"]
    breakfast["categories"].pop()
    lunch["categories"][0]["options"][0]["amount"] = 100
    lunch["categories"].append(
        {"category": "Secondi", "options": [{**FISH, "position": 0}]}
    )
    return {"days": [monday]}


@pytest.fixture
def user(client: TestClient, database: Session) -> User:
    sign_in(client)
    assert client.post("/api/diet-plans", json=sample_document()).status_code == 201
    return database.scalars(select(User)).one()


def _upload_new_diet(client: TestClient, database: Session) -> None:
    assert client.post("/api/diet-plans", json=new_diet()).status_code == 201
    plan = database.scalars(select(DietPlan).where(DietPlan.is_active)).one()
    plan.uploaded_at = UPLOAD
    database.commit()


def _weekly(
    database: Session,
    user: User,
    slot: tuple[str, str],
    *choices: dict[str, object],
    weekday: int = 0,
) -> None:
    database.add(
        WeeklyDefault(
            user_id=user.id,
            weekday=weekday,
            meal=slot[0],
            category=slot[1],
            valid_from=WEEKLY_START,
            choices=list(choices),
            updated_at=OLD_SAVE,
        )
    )
    database.commit()


def _override(
    database: Session,
    user: User,
    target_date: date,
    slot: tuple[str, str],
    *choices: dict[str, object],
) -> None:
    database.add(
        DayOverride(
            user_id=user.id,
            date=target_date,
            meal=slot[0],
            category=slot[1],
            choices=list(choices),
            updated_at=OLD_SAVE,
        )
    )
    database.commit()


def _save(
    client: TestClient,
    target_date: date,
    slot: tuple[str, str],
    choices: list[dict[str, object]] | None,
) -> dict[str, object]:
    response = client.put(
        f"/api/days/{target_date.isoformat()}/slot",
        json={"meal": slot[0], "category": slot[1], "choices": choices},
    )
    assert response.status_code == 200
    return response.json()


def _slots(client: TestClient, path: str) -> dict[tuple[str, str], dict[str, object]]:
    response = client.get(path)
    assert response.status_code == 200
    return {
        (meal["meal"], category["category"]): category
        for meal in response.json()["meals"]
        for category in meal["categories"]
    }


def _day(
    client: TestClient, target_date: date
) -> dict[tuple[str, str], dict[str, object]]:
    return _slots(client, f"/api/days/{target_date.isoformat()}/options")


def _flags(client: TestClient, slot: tuple[str, str] = PRIMI) -> list[bool]:
    return [
        bool(_day(client, target_date)[slot]["needs_review"])
        for target_date in (BEFORE, UPLOAD_DAY, AFTER)
    ]


def test_an_old_weekly_amount_is_flagged_from_the_upload_onwards(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, PRIMI, PASTA)
    assert _flags(client) == [False, False, False]

    _upload_new_diet(client, database)

    assert _flags(client) == [False, True, True]
    assert _day(client, AFTER)[PRIMI]["choices"] == [PASTA]
    assert _slots(client, "/api/weekly-plan/0")[PRIMI]["needs_review"] is True


def test_an_old_amount_saved_for_a_date_is_flagged(
    client: TestClient, database: Session, user: User
) -> None:
    for target_date in (BEFORE, UPLOAD_DAY, AFTER):
        _override(database, user, target_date, PRIMI, PASTA)

    _upload_new_diet(client, database)

    assert _flags(client) == [False, True, True]


def test_an_old_choice_the_new_diet_still_offers_is_not_flagged(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, PRIMI, NEW_PASTA)

    _upload_new_diet(client, database)

    assert _flags(client) == [False, False, False]


def test_an_old_custom_option_is_not_flagged(
    client: TestClient, database: Session, user: User
) -> None:
    spelt = {"name": "Farro", "amount": 60, "unit": "g"}
    database.add(
        CustomOption(user_id=user.id, meal=PRIMI[0], category=PRIMI[1], **spelt)
    )
    _weekly(database, user, PRIMI, spelt)

    _upload_new_diet(client, database)

    assert _flags(client) == [False, False, False]
    # It is offered, so saving it for a date still follows the weekly plan.
    assert _save(client, AFTER, PRIMI, [spelt])["overridden"] is False


def test_one_old_choice_among_several_flags_the_category(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, PRIMI, NEW_PASTA, PASTA)

    _upload_new_diet(client, database)

    assert _flags(client) == [False, True, True]


def test_an_amount_edited_after_the_upload_is_not_flagged(
    client: TestClient, database: Session, user: User
) -> None:
    _upload_new_diet(client, database)

    _save(client, AFTER, PRIMI, [{**PASTA, "amount": 90}])

    primi = _day(client, AFTER)[PRIMI]
    assert primi["needs_review"] is False
    assert primi["current"] == [{**PASTA, "amount": 90}]


def test_saving_the_weekly_plan_clears_the_flag(
    client: TestClient,
    database: Session,
    user: User,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _weekly(database, user, PRIMI, PASTA)
    _upload_new_diet(client, database)
    monkeypatch.setattr(service, "_today", lambda: UPLOAD_DAY)

    # Even with the same old amount: the user has now confirmed it.
    response = client.put(
        "/api/weekly-plan/0/slot",
        json={
            "meal": PRIMI[0],
            "category": PRIMI[1],
            "choices": [PASTA],
            "valid_from": UPLOAD_DAY.isoformat(),
        },
    )

    assert response.status_code == 200
    assert _flags(client) == [False, False, False]
    assert _slots(client, "/api/weekly-plan/0")[PRIMI]["needs_review"] is False


def test_confirming_a_flagged_weekly_choice_clears_it_for_that_date_only(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, PRIMI, PASTA)
    _upload_new_diet(client, database)

    # The second save must not undo the first.
    for _ in range(2):
        assert _save(client, AFTER, PRIMI, [PASTA])["overridden"] is True
        assert _flags(client) == [False, True, False]

    assert _save(client, AFTER, PRIMI, None)["overridden"] is False
    assert _flags(client) == [False, True, True]


def test_saving_the_weekly_choice_before_the_upload_is_not_a_change(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, PRIMI, PASTA)
    _upload_new_diet(client, database)

    assert _save(client, BEFORE, PRIMI, [PASTA])["overridden"] is False


def test_a_new_category_is_empty(
    client: TestClient, database: Session, user: User
) -> None:
    _upload_new_diet(client, database)

    mains = _day(client, AFTER)[MAINS]
    assert mains["choices"] == []
    assert mains["needs_review"] is False


@pytest.mark.parametrize("source", ["weekly", "override"])
def test_a_dropped_category_only_shows_before_the_upload(
    client: TestClient, database: Session, user: User, source: str
) -> None:
    if source == "weekly":
        _weekly(database, user, SALADS, SALAD)
    else:
        for target_date in (BEFORE, UPLOAD_DAY, AFTER):
            _override(database, user, target_date, SALADS, SALAD)
    before = _day(client, BEFORE)[SALADS]

    _upload_new_diet(client, database)

    # The diet has no options for it any more, so its choice moves to current.
    assert _day(client, BEFORE)[SALADS] == {
        **before,
        "options": [],
        "current": [SALAD],
    }
    assert SALADS not in _day(client, UPLOAD_DAY)
    assert SALADS not in _day(client, AFTER)
    assert SALADS not in _slots(client, "/api/weekly-plan/0")


def test_a_dropped_category_without_choices_is_hidden_everywhere(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, SALADS)

    _upload_new_diet(client, database)

    assert SALADS not in _day(client, BEFORE)


def test_a_dropped_category_cleared_for_a_past_date_can_still_be_reset(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, SALADS, SALAD)
    _upload_new_diet(client, database)

    cleared = _save(client, BEFORE, SALADS, [])
    assert cleared["overridden"] is True
    assert _day(client, BEFORE)[SALADS]["choices"] == []

    reset = _save(client, BEFORE, SALADS, None)
    assert reset["choices"] == [SALAD]
    assert _day(client, BEFORE)[SALADS]["choices"] == [SALAD]


@pytest.mark.parametrize("target_date", [UPLOAD_DAY, AFTER])
def test_a_dropped_weekly_category_cannot_be_saved_from_the_upload_onwards(
    client: TestClient, database: Session, user: User, target_date: date
) -> None:
    _weekly(database, user, SALADS, SALAD)
    _upload_new_diet(client, database)

    response = client.put(
        f"/api/days/{target_date.isoformat()}/slot",
        json={"meal": SALADS[0], "category": SALADS[1], "choices": []},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_ERROR"


def test_a_dropped_weekday_only_opens_before_the_upload(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, DINNER, FISH, weekday=1)

    _upload_new_diet(client, database)

    path = f"/api/days/{TUESDAY_BEFORE.isoformat()}/options"
    assert client.get(path).json()["day"] == ""
    dinner = _day(client, TUESDAY_BEFORE)
    assert list(dinner) == [DINNER]
    assert dinner[DINNER]["choices"] == [FISH]
    assert _save(client, TUESDAY_BEFORE, DINNER, [])["overridden"] is True

    after = client.get(f"/api/days/{TUESDAY_AFTER.isoformat()}/options")
    assert after.status_code == 404
    assert after.json()["code"] == "NOT_FOUND"
    assert client.get("/api/weekly-plan/1").status_code == 404


def test_a_dropped_weekday_without_choices_is_not_found(
    client: TestClient, database: Session, user: User
) -> None:
    _upload_new_diet(client, database)

    response = client.get(f"/api/days/{TUESDAY_BEFORE.isoformat()}/options")

    assert response.status_code == 404


def test_another_users_choices_never_bring_back_a_dropped_category(
    client: TestClient, database: Session, user: User
) -> None:
    grace = User(email="grace@example.com")
    database.add(grace)
    database.flush()
    _weekly(database, grace, SALADS, SALAD)
    _override(database, grace, BEFORE, DINNER, FISH)

    _upload_new_diet(client, database)

    monday = _day(client, BEFORE)
    assert SALADS not in monday
    assert DINNER not in monday
    for slot in (SALADS, DINNER):
        response = client.put(
            f"/api/days/{BEFORE.isoformat()}/slot",
            json={"meal": slot[0], "category": slot[1], "choices": []},
        )
        assert response.status_code == 422


def _inactive(client: TestClient) -> list[dict[str, object]]:
    response = client.get("/api/weekly-plan/inactive")
    assert response.status_code == 200
    return response.json()


def _save_weekly(
    client: TestClient,
    weekday: int,
    slot: tuple[str, str],
    choices: list[dict[str, object]],
    valid_from: date = UPLOAD_DAY,
) -> int:
    return client.put(
        f"/api/weekly-plan/{weekday}/slot",
        json={
            "meal": slot[0],
            "category": slot[1],
            "choices": choices,
            "valid_from": valid_from.isoformat(),
        },
    ).status_code


@pytest.fixture
def _today_is_upload_day(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(service, "_today", lambda: UPLOAD_DAY)


INACTIVE_SALADS = {
    "weekday": 0,
    "meal": SALADS[0],
    "category": SALADS[1],
    "choices": [SALAD],
}
INACTIVE_DINNER = {
    "weekday": 1,
    "meal": DINNER[0],
    "category": DINNER[1],
    "choices": [FISH],
}


def test_choices_become_inactive_when_the_new_diet_drops_their_category(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, DINNER, FISH, weekday=1)
    _weekly(database, user, SALADS, SALAD)
    _weekly(database, user, PRIMI, PASTA)
    assert _inactive(client) == []

    _upload_new_diet(client, database)

    # Primi is outdated but still in the diet, so it is only flagged.
    assert _inactive(client) == [INACTIVE_SALADS, INACTIVE_DINNER]


def test_a_category_is_inactive_only_on_the_weekdays_that_lost_it(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, PRIMI, PASTA)
    # The diet has Primi on Mondays, but not on Tuesdays.
    _weekly(database, user, PRIMI, PASTA, weekday=1)

    _upload_new_diet(client, database)

    assert [item["weekday"] for item in _inactive(client)] == [1]


@pytest.mark.usefixtures("_today_is_upload_day")
def test_removing_an_inactive_choice_keeps_past_days(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, SALADS, SALAD)
    _weekly(database, user, DINNER, FISH, weekday=1)
    _upload_new_diet(client, database)

    # Removing it twice, as with a double click, is fine.
    for _ in range(2):
        assert _save_weekly(client, 0, SALADS, []) == 200

    assert _inactive(client) == [INACTIVE_DINNER]
    assert _day(client, BEFORE)[SALADS]["choices"] == [SALAD]

    # A later diet that has the category again finds it empty.
    assert client.post("/api/diet-plans", json=sample_document()).status_code == 201
    assert _day(client, AFTER)[SALADS]["choices"] == []


def test_a_choice_that_was_not_removed_comes_back_with_its_category(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, SALADS, SALAD)
    _upload_new_diet(client, database)
    assert _inactive(client) == [INACTIVE_SALADS]

    assert client.post("/api/diet-plans", json=sample_document()).status_code == 201

    assert _inactive(client) == []
    assert _slots(client, "/api/weekly-plan/0")[SALADS]["choices"] == [SALAD]


def test_only_the_latest_weekly_choice_is_listed(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, SALADS, SALAD)
    later = {"name": "Rucola", "amount": None, "unit": None}
    database.add(
        WeeklyDefault(
            user_id=user.id,
            weekday=0,
            meal=SALADS[0],
            category=SALADS[1],
            valid_from=BEFORE,
            choices=[later],
            updated_at=OLD_SAVE,
        )
    )
    database.commit()

    _upload_new_diet(client, database)

    assert _inactive(client) == [{**INACTIVE_SALADS, "choices": [later]}]


@pytest.mark.usefixtures("_today_is_upload_day")
def test_a_dropped_category_cannot_get_new_weekly_choices(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, SALADS, SALAD)
    _upload_new_diet(client, database)

    assert _save_weekly(client, 0, SALADS, [FISH]) == 422
    assert _inactive(client) == [INACTIVE_SALADS]


@pytest.mark.usefixtures("_today_is_upload_day")
def test_a_category_never_in_the_weekly_plan_cannot_be_cleared(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, SALADS, SALAD)
    _upload_new_diet(client, database)

    # An unknown category, and a known one on another weekday.
    assert _save_weekly(client, 0, ("Pranzo", "Dolci"), []) == 422
    assert _save_weekly(client, 1, SALADS, []) == 422
    assert len(database.scalars(select(WeeklyDefault)).all()) == 1


@pytest.mark.usefixtures("_today_is_upload_day")
def test_another_users_inactive_choices_stay_private(
    client: TestClient, database: Session, user: User
) -> None:
    grace = User(email="grace@example.com")
    database.add(grace)
    database.flush()
    # Grace has no diet, and Ada's diet must not decide what is inactive for her.
    _weekly(database, grace, SALADS, SALAD)
    _upload_new_diet(client, database)

    assert _inactive(client) == []
    assert _save_weekly(client, 0, SALADS, []) == 422
    rows = database.scalars(select(WeeklyDefault)).all()
    assert [(row.user_id, row.choices) for row in rows] == [(grace.id, [SALAD])]


def test_another_users_diet_does_not_make_a_choice_active(
    client: TestClient, database: Session, user: User
) -> None:
    _weekly(database, user, SALADS, SALAD)
    _upload_new_diet(client, database)
    grace = User(email="grace@example.com")
    database.add(grace)
    database.flush()
    replace_active_plan(
        database, grace.id, PlanDocument.model_validate(sample_document())
    )

    assert _inactive(client) == [INACTIVE_SALADS]


def test_a_new_user_has_no_inactive_choices(client: TestClient) -> None:
    sign_in(client)

    assert _inactive(client) == []


def test_inactive_choices_require_a_session(client: TestClient) -> None:
    response = client.get("/api/weekly-plan/inactive")

    assert response.status_code == 401
    assert response.json()["code"] == "UNAUTHORIZED"
