from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.diet.limits import MAX_OPTIONS_PER_CATEGORY
from app.models.custom_option import CustomOption
from app.models.day import DayOverride, WeeklyDefault
from app.models.user import User
from app.weekly_plan import service
from tests.test_days import _category
from tests.test_diet_plans import replacement_document, sample_document, sign_in

MONDAY, TUESDAY, WEDNESDAY = 0, 1, 2
YESTERDAY = date(2027, 1, 3)
TODAY = date(2027, 1, 4)
TOMORROW = date(2027, 1, 5)
NEXT_WEEK = date(2027, 1, 11)

PRIMI = {"meal": "Pranzo", "category": "Primi"}
PASTA = {"name": "Pasta", "amount": 80, "unit": "g"}
RICE = {"name": "Riso", "amount": 70, "unit": "g"}


@pytest.fixture(autouse=True)
def _fixed_today(monkeypatch: pytest.MonkeyPatch) -> None:
    _set_today(monkeypatch, TODAY)


def _set_today(monkeypatch: pytest.MonkeyPatch, today: date) -> None:
    monkeypatch.setattr(service, "_today", lambda: today)


def _url(weekday: int | str = MONDAY) -> str:
    return f"/api/weekly-plan/{weekday}"


def _body(*choices: dict[str, object], valid_from: date = TODAY) -> dict[str, object]:
    return {**PRIMI, "choices": list(choices), "valid_from": valid_from.isoformat()}


def _save(
    client: TestClient, *choices: dict[str, object], valid_from: date = TODAY
) -> None:
    response = client.put(f"{_url()}/slot", json=_body(*choices, valid_from=valid_from))
    assert response.status_code == 200


def _primi(client: TestClient) -> dict[str, object]:
    response = client.get(_url())
    assert response.status_code == 200
    return _category(response.json(), "Pranzo", "Primi")


def _rows(database: Session) -> list[tuple[date, list[str]]]:
    return [
        (row.valid_from, [choice["name"] for choice in row.choices])
        for row in database.scalars(
            select(WeeklyDefault).order_by(WeeklyDefault.valid_from)
        )
    ]


def _signed_in_with_plan(client: TestClient) -> None:
    sign_in(client)
    assert client.post("/api/diet-plans", json=sample_document()).status_code == 201


def _other_user_with_default(database: Session, **values: object) -> User:
    grace = User(email="grace@example.com")
    database.add(grace)
    database.flush()
    database.add(_default(grace.id, **values))
    database.commit()
    return grace


def _default(user_id: int, **values: object) -> WeeklyDefault:
    return WeeklyDefault(
        **{
            "user_id": user_id,
            "weekday": MONDAY,
            **PRIMI,
            "valid_from": TODAY,
            "choices": [RICE],
            "updated_at": datetime.now(UTC),
            **values,
        }
    )


def test_a_new_weekly_plan_has_the_diets_options_and_no_choices(
    client: TestClient,
) -> None:
    _signed_in_with_plan(client)

    response = client.get(_url(MONDAY))

    assert response.status_code == 200
    # Nothing is saved yet, so it matches the options of a date never changed.
    assert response.json() == client.get("/api/days/2027-01-04/options").json()
    assert _primi(client)["choices"] == []


def test_a_saved_category_is_returned_and_shown_for_that_weekday_only(
    client: TestClient,
) -> None:
    _signed_in_with_plan(client)

    saved = client.put(f"{_url()}/slot", json=_body(PASTA))

    assert saved.status_code == 200
    assert saved.json() == _body(PASTA)
    primi = _primi(client)
    assert primi["choices"] == [PASTA]
    assert primi["current"] == []
    assert primi["overridden"] is False
    monday = client.get(_url(MONDAY)).json()
    assert _category(monday, "Colazione", "Contorni")["choices"] == []
    tuesday = client.get(_url(TUESDAY)).json()
    assert _category(tuesday, "Cena", "Secondi")["choices"] == []


def test_several_choices_keep_the_order_they_were_picked(client: TestClient) -> None:
    _signed_in_with_plan(client)

    _save(client, RICE, PASTA)

    assert _primi(client)["choices"] == [RICE, PASTA]
    assert _primi(client)["current"] == [RICE]


def test_custom_options_and_multiple_choices_are_offered(
    client: TestClient, database: Session
) -> None:
    _signed_in_with_plan(client)
    user = database.scalars(select(User)).one()
    database.add(CustomOption(user_id=user.id, **PRIMI, **RICE))
    database.commit()
    preference = client.put(
        "/api/category-preferences", json={"category": "Primi", "multi_select": True}
    )
    assert preference.status_code == 200

    _save(client, RICE)

    primi = _primi(client)
    assert [option["name"] for option in primi["custom_options"]] == ["Riso"]
    assert primi["multi_select"] is True
    assert primi["current"] == []


def test_saving_twice_on_the_same_day_keeps_one_row(
    client: TestClient, database: Session
) -> None:
    _signed_in_with_plan(client)

    _save(client, PASTA)
    _save(client, RICE)

    assert _rows(database) == [(TODAY, ["Riso"])]
    assert _primi(client)["choices"] == [RICE]


def test_saving_on_a_later_day_keeps_the_earlier_choice(
    client: TestClient, database: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _signed_in_with_plan(client)
    _save(client, PASTA)

    _set_today(monkeypatch, NEXT_WEEK)
    _save(client, RICE, valid_from=NEXT_WEEK)

    assert _rows(database) == [(TODAY, ["Pasta"]), (NEXT_WEEK, ["Riso"])]
    assert _primi(client)["choices"] == [RICE]


def test_clearing_a_category_keeps_the_earlier_choice_for_past_days(
    client: TestClient, database: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _signed_in_with_plan(client)
    _save(client, PASTA)

    _set_today(monkeypatch, NEXT_WEEK)
    _save(client, valid_from=NEXT_WEEK)

    assert _rows(database) == [(TODAY, ["Pasta"]), (NEXT_WEEK, [])]
    assert _primi(client)["choices"] == []


def test_a_save_replaces_one_made_with_a_later_local_date(
    client: TestClient, database: Session
) -> None:
    _signed_in_with_plan(client)
    _save(client, PASTA, valid_from=TOMORROW)
    assert _primi(client)["choices"] == [PASTA]

    _save(client, RICE, valid_from=TODAY)

    assert _rows(database) == [(TODAY, ["Riso"])]
    assert _primi(client)["choices"] == [RICE]


@pytest.mark.parametrize("valid_from", [YESTERDAY, TODAY, TOMORROW])
def test_valid_from_can_be_one_day_away_from_the_servers_date(
    client: TestClient, database: Session, valid_from: date
) -> None:
    _signed_in_with_plan(client)

    _save(client, PASTA, valid_from=valid_from)

    assert _rows(database) == [(valid_from, ["Pasta"])]


@pytest.mark.parametrize("valid_from", [date(2027, 1, 2), date(2027, 1, 6)])
def test_valid_from_further_away_is_rejected(
    client: TestClient, database: Session, valid_from: date
) -> None:
    _signed_in_with_plan(client)

    response = client.put(f"{_url()}/slot", json=_body(PASTA, valid_from=valid_from))

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_ERROR"
    assert response.json()["detail"] == "valid_from must be today's date"
    assert _rows(database) == []


def test_the_servers_date_is_the_default_today(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.undo()

    assert abs((service._today() - datetime.now(UTC).date()).days) <= 1


@pytest.mark.parametrize(
    ("weekday", "meal", "category"),
    [
        (MONDAY, "Pranzo", "Secondi"),
        (MONDAY, "Cena", "Primi"),
        (TUESDAY, "Pranzo", "Primi"),
        (WEDNESDAY, "Pranzo", "Primi"),
    ],
)
def test_a_category_must_be_in_the_plan_for_that_weekday(
    client: TestClient, database: Session, weekday: int, meal: str, category: str
) -> None:
    _signed_in_with_plan(client)

    response = client.put(
        f"{_url(weekday)}/slot",
        json={**_body(PASTA), "meal": meal, "category": category},
    )

    assert response.status_code == 422
    assert (
        response.json()["detail"] == "Not a meal and category of the active diet plan"
    )
    assert _rows(database) == []


@pytest.mark.parametrize(
    "changes",
    [
        {"choices": None},
        {"choices": [PASTA, PASTA]},
        {"choices": [{**PASTA, "amount": 0}]},
        {
            "choices": [
                {"name": f"Pasta {index}"}
                for index in range(MAX_OPTIONS_PER_CATEGORY + 1)
            ]
        },
        {"category": ""},
        {"valid_from": "2027-02-30"},
        {"valid_from": None},
    ],
    ids=[
        "null choices",
        "same choice twice",
        "zero amount",
        "too many choices",
        "empty category",
        "invalid date",
        "no date",
    ],
)
def test_an_invalid_save_keeps_the_saved_choices(
    client: TestClient, changes: dict[str, object]
) -> None:
    _signed_in_with_plan(client)
    _save(client, PASTA)

    response = client.put(f"{_url()}/slot", json={**_body(RICE), **changes})

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_ERROR"
    assert _primi(client)["choices"] == [PASTA]


@pytest.mark.parametrize("weekday", [-1, 7, "monday"])
def test_an_invalid_weekday_is_rejected(client: TestClient, weekday: int | str) -> None:
    sign_in(client)

    assert client.get(_url(weekday)).status_code == 422
    assert client.put(f"{_url(weekday)}/slot", json=_body(PASTA)).status_code == 422


def test_without_a_plan_for_the_weekday_nothing_is_found(client: TestClient) -> None:
    sign_in(client)
    assert client.get(_url(MONDAY)).status_code == 404
    assert client.put(f"{_url()}/slot", json=_body(PASTA)).status_code == 422

    assert client.post("/api/diet-plans", json=sample_document()).status_code == 201
    missing = client.get(_url(WEDNESDAY))
    assert missing.status_code == 404
    assert missing.json()["code"] == "NOT_FOUND"


def test_weekly_choices_survive_a_new_diet(client: TestClient) -> None:
    _signed_in_with_plan(client)
    _save(client, PASTA)

    # The new diet drops the category, and the next one brings it back.
    for document in (replacement_document(), sample_document()):
        assert client.post("/api/diet-plans", json=document).status_code == 201

    assert _primi(client)["choices"] == [PASTA]


def test_saving_the_weekly_plan_does_not_change_saved_days(
    client: TestClient, database: Session
) -> None:
    _signed_in_with_plan(client)
    day = client.put("/api/days/2027-01-04/slot", json={**PRIMI, "choices": [RICE]})
    assert day.status_code == 200

    _save(client, PASTA)

    assert database.scalars(select(DayOverride.choices)).all() == [[RICE]]


@pytest.mark.parametrize("choices", [[PASTA], []])
def test_another_users_weekly_plan_stays_private(
    client: TestClient, database: Session, choices: list[dict[str, object]]
) -> None:
    # A later date, so it would win if the queries mixed users.
    grace = _other_user_with_default(database, valid_from=TOMORROW)
    _signed_in_with_plan(client)

    assert _primi(client)["choices"] == []
    _save(client, *choices)

    assert _primi(client)["choices"] == choices
    grace_rows = database.execute(
        select(WeeklyDefault.valid_from, WeeklyDefault.choices).where(
            WeeklyDefault.user_id == grace.id
        )
    ).all()
    assert [tuple(row) for row in grace_rows] == [(TOMORROW, [RICE])]


def test_a_category_has_one_row_per_start_date(
    client: TestClient, database: Session
) -> None:
    grace = _other_user_with_default(database)

    database.add(_default(grace.id, choices=[PASTA]))
    with pytest.raises(IntegrityError):
        database.commit()
    database.rollback()


def test_a_failed_save_keeps_the_previous_choices(
    client: TestClient, database: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _signed_in_with_plan(client)
    _save(client, PASTA)

    def fail_commit(self: Session) -> None:
        raise RuntimeError("commit failed")

    with monkeypatch.context() as patch:
        patch.setattr(Session, "commit", fail_commit)
        with pytest.raises(RuntimeError, match="commit failed"):
            client.put(f"{_url()}/slot", json=_body(RICE))

    database.expire_all()
    assert _primi(client)["choices"] == [PASTA]


def test_weekly_plan_routes_require_a_session(client: TestClient) -> None:
    for response in (
        client.get(_url()),
        client.put(f"{_url()}/slot", json=_body(PASTA)),
    ):
        assert response.status_code == 401
        assert response.json()["code"] == "UNAUTHORIZED"
