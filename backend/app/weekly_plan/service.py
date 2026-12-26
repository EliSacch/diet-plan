from collections.abc import Sequence
from datetime import UTC, date, datetime

from sqlalchemy import and_, delete, func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.days.slots import (
    build_options,
    not_in_plan_error,
    plan_day_for,
    plan_slots,
    wait_for_other_saves,
)
from app.models.day import WeeklyDefault
from app.schemas.day import DayOptions, OptionValues
from app.schemas.weekly_plan import WeeklySlot, WeeklySlotInput


def get_weekly_options(db: Session, user_id: int, weekday: int) -> DayOptions:
    plan_day = plan_day_for(db, user_id, weekday)
    choices_by_slot = {
        (default.meal, default.category): [
            OptionValues.model_validate(choice) for choice in default.choices
        ]
        for default in _latest_defaults(db, user_id, weekday)
    }
    return build_options(db, user_id, plan_day, choices_by_slot, overridden=set())


def save_weekly_slot(
    db: Session, user_id: int, weekday: int, slot: WeeklySlotInput
) -> WeeklySlot:
    # The browser sends its own date, which can be a day away from the server's.
    if abs((slot.valid_from - _today()).days) > 1:
        raise AppError(422, "validation_error", "valid_from must be today's date")

    try:
        wait_for_other_saves(db, user_id)
        if (slot.meal, slot.category) not in plan_slots(db, user_id, weekday):
            raise not_in_plan_error()

        same_slot = and_(
            WeeklyDefault.user_id == user_id,
            WeeklyDefault.weekday == weekday,
            WeeklyDefault.meal == slot.meal,
            WeeklyDefault.category == slot.category,
        )
        # A save applies from valid_from onwards, so it replaces that day's row and
        # any later one. A later one exists when the user moved to an earlier time
        # zone since the last save.
        db.execute(
            delete(WeeklyDefault).where(
                same_slot, WeeklyDefault.valid_from >= slot.valid_from
            )
        )
        values = [choice.model_dump() for choice in slot.choices]
        db.add(
            WeeklyDefault(
                user_id=user_id,
                weekday=weekday,
                meal=slot.meal,
                category=slot.category,
                valid_from=slot.valid_from,
                choices=values,
                updated_at=datetime.now(UTC),
            )
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return WeeklySlot(
        meal=slot.meal,
        category=slot.category,
        choices=[OptionValues.model_validate(value) for value in values],
        valid_from=slot.valid_from,
    )


def _latest_defaults(
    db: Session, user_id: int, weekday: int
) -> Sequence[WeeklyDefault]:
    # Not compared with the server's date: a user ahead of UTC can have saved with
    # tomorrow's date, and must see that choice now.
    latest = (
        select(
            WeeklyDefault.meal,
            WeeklyDefault.category,
            func.max(WeeklyDefault.valid_from).label("valid_from"),
        )
        .where(WeeklyDefault.user_id == user_id, WeeklyDefault.weekday == weekday)
        .group_by(WeeklyDefault.meal, WeeklyDefault.category)
        .subquery()
    )
    return db.scalars(
        select(WeeklyDefault)
        .join(
            latest,
            and_(
                WeeklyDefault.meal == latest.c.meal,
                WeeklyDefault.category == latest.c.category,
                WeeklyDefault.valid_from == latest.c.valid_from,
            ),
        )
        .where(WeeklyDefault.user_id == user_id, WeeklyDefault.weekday == weekday)
    ).all()


def _today() -> date:
    return datetime.now(UTC).date()
