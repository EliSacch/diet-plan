"""How a date combines the weekly plan with its own changes."""

from collections.abc import Callable
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.day import DayOverride, WeeklyDefault
from app.models.user import User
from app.weekly_plan import service
from tests.test_days import _category
from tests.test_diet_plans import sample_document, sign_in

DEC_28 = date(2026, 12, 28)
JAN_4 = date(2027, 1, 4)
JAN_5 = date(2027, 1, 5)
JAN_11 = date(2027, 1, 11)
JAN_18 = date(2027, 1, 18)
JAN_25 = date(2027, 1, 25)
FEB_1 = date(2027, 2, 1)

PRIMI = {"meal": "Pranzo", "category": "Primi"}
PASTA = {"name": "Pasta", "amount": 80, "unit": "g"}
RICE = {"name": "Riso", "amount": 70, "unit": "g"}
SPELT = {"name": "Farro", "amount": 60, "unit": "g"}


type SaveWeekly = Callable[..., None]


@pytest.fixture(autouse=True)
def _plan(client: TestClient) -> None:
    sign_in(client)
    assert client.post("/api/diet-plans", json=sample_document()).status_code == 201


@pytest.fixture
def save_weekly(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> SaveWeekly:
    """Save the Monday Primi in the weekly plan, as if today were the given date."""

    def save(today: date, *choices: dict[str, object]) -> None:
        monkeypatch.setattr(service, "_today", lambda: today)
        response = client.put(
            "/api/weekly-plan/0/slot",
            json={
                **PRIMI,
                "choices": list(choices),
                "valid_from": today.isoformat(),
            },
        )
        assert response.status_code == 200

    return save


def _save_date(
    client: TestClient, target_date: date, choices: list[dict[str, object]] | None
) -> dict[str, object]:
    response = client.put(
        f"/api/days/{target_date.isoformat()}/slot",
        json={**PRIMI, "choices": choices},
    )
    assert response.status_code == 200
    return response.json()


def _primi(client: TestClient, target_date: date) -> dict[str, object]:
    options = client.get(f"/api/days/{target_date.isoformat()}/options").json()
    return _category(options, "Pranzo", "Primi")


def _shown(client: TestClient, target_date: date) -> tuple[list[str], bool]:
    primi = _primi(client, target_date)
    return [choice["name"] for choice in primi["choices"]], primi["overridden"]


def _overrides(database: Session) -> list[date]:
    return list(database.scalars(select(DayOverride.date).order_by(DayOverride.date)))


def test_each_date_shows_its_change_or_the_weekly_plan_in_effect(
    client: TestClient, save_weekly: SaveWeekly
) -> None:
    save_weekly(JAN_4, PASTA)
    _save_date(client, JAN_11, [RICE])
    save_weekly(JAN_25, SPELT)

    assert {
        day.isoformat(): _shown(client, day)
        for day in (DEC_28, JAN_4, JAN_11, JAN_18, JAN_25, FEB_1)
    } == {
        "2026-12-28": ([], False),
        "2027-01-04": (["Pasta"], False),
        "2027-01-11": (["Riso"], True),
        "2027-01-18": (["Pasta"], False),
        "2027-01-25": (["Farro"], False),
        "2027-02-01": (["Farro"], False),
    }


def test_a_weekly_choice_only_applies_to_its_weekday_and_category(
    client: TestClient, save_weekly: SaveWeekly
) -> None:
    save_weekly(JAN_4, PASTA)

    monday = client.get("/api/days/2027-01-04/options").json()
    tuesday = client.get(f"/api/days/{JAN_5.isoformat()}/options").json()

    assert _category(monday, "Colazione", "Contorni")["choices"] == []
    assert _category(tuesday, "Cena", "Secondi")["choices"] == []


def test_a_weekly_choice_that_is_not_offered_is_current(
    client: TestClient, save_weekly: SaveWeekly
) -> None:
    save_weekly(JAN_4, PASTA, RICE)

    primi = _primi(client, JAN_4)

    assert primi["choices"] == [PASTA, RICE]
    assert primi["current"] == [RICE]


def test_a_cleared_date_stays_empty_when_the_weekly_plan_changes(
    client: TestClient, save_weekly: SaveWeekly
) -> None:
    save_weekly(JAN_4, PASTA)

    cleared = _save_date(client, JAN_25, [])
    save_weekly(JAN_11, SPELT)

    assert cleared == {**PRIMI, "choices": [], "overridden": True}
    assert _shown(client, JAN_25) == ([], True)
    assert _shown(client, JAN_18) == (["Farro"], False)


def test_reset_goes_back_to_the_weekly_plan_in_effect_on_that_date(
    client: TestClient, database: Session, save_weekly: SaveWeekly
) -> None:
    save_weekly(JAN_4, PASTA)
    save_weekly(JAN_25, SPELT)
    for target_date in (JAN_18, FEB_1):
        _save_date(client, target_date, [RICE])

    past = _save_date(client, JAN_18, None)
    later = _save_date(client, FEB_1, None)

    assert past == {**PRIMI, "choices": [PASTA], "overridden": False}
    assert later == {**PRIMI, "choices": [SPELT], "overridden": False}
    assert _shown(client, JAN_18) == (["Pasta"], False)
    assert _shown(client, FEB_1) == (["Farro"], False)
    assert _overrides(database) == []


def test_choosing_the_weekly_plan_again_removes_the_change(
    client: TestClient, database: Session, save_weekly: SaveWeekly
) -> None:
    save_weekly(JAN_4, PASTA)
    _save_date(client, JAN_11, [RICE])
    assert _overrides(database) == [JAN_11]

    saved = _save_date(client, JAN_11, [PASTA])
    assert saved == {**PRIMI, "choices": [PASTA], "overridden": False}
    assert _overrides(database) == []

    # The date follows the weekly plan again.
    save_weekly(JAN_11, SPELT)
    assert _shown(client, JAN_11) == (["Farro"], False)


def test_the_same_choices_in_another_order_are_not_a_change(
    client: TestClient, database: Session, save_weekly: SaveWeekly
) -> None:
    save_weekly(JAN_4, PASTA, RICE)

    saved = _save_date(client, JAN_11, [RICE, PASTA])

    assert saved == {**PRIMI, "choices": [PASTA, RICE], "overridden": False}
    assert _overrides(database) == []


@pytest.mark.parametrize(
    "choices",
    [[{**PASTA, "amount": 100}], [PASTA, RICE], [{**PASTA, "unit": "ml"}]],
    ids=["amount", "extra choice", "unit"],
)
def test_any_difference_from_the_weekly_plan_is_saved(
    client: TestClient,
    database: Session,
    save_weekly: SaveWeekly,
    choices: list[dict[str, object]],
) -> None:
    save_weekly(JAN_4, PASTA)

    saved = _save_date(client, JAN_11, choices)

    assert saved == {**PRIMI, "choices": choices, "overridden": True}
    assert _overrides(database) == [JAN_11]


def test_clearing_the_weekly_plan_empties_later_dates_only(
    client: TestClient, database: Session, save_weekly: SaveWeekly
) -> None:
    save_weekly(JAN_4, PASTA)
    save_weekly(JAN_11)

    assert _shown(client, JAN_4) == (["Pasta"], False)
    assert _shown(client, JAN_11) == ([], False)
    # The weekly plan is already empty, so clearing the date changes nothing.
    assert _save_date(client, JAN_18, [])["overridden"] is False
    assert _overrides(database) == []


def test_another_users_weekly_plan_never_reaches_a_date(
    client: TestClient, database: Session
) -> None:
    grace = User(email="grace@example.com")
    database.add(grace)
    database.flush()
    database.add(
        WeeklyDefault(
            user_id=grace.id,
            weekday=0,
            **PRIMI,
            valid_from=JAN_4,
            choices=[PASTA],
            updated_at=datetime.now(UTC),
        )
    )
    database.commit()

    assert _shown(client, JAN_11) == ([], False)
    # Equal to the other user's weekly plan, but still a change for this user.
    assert _save_date(client, JAN_11, [PASTA])["overridden"] is True
    assert _save_date(client, JAN_11, None)["choices"] == []
