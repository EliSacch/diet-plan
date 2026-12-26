from datetime import UTC, date, datetime

from sqlalchemy import and_, delete, func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.days.slots import (
    SavedChoices,
    Slot,
    build_options,
    no_plan_day_error,
    not_in_plan_error,
    plan_slots,
    wait_for_other_saves,
)
from app.diet.service import active_plan_day
from app.models.day import WeeklyDefault
from app.schemas.day import DayOptions, OptionValues
from app.schemas.weekly_plan import WeeklySlot, WeeklySlotInput


def get_weekly_options(db: Session, user_id: int, weekday: int) -> DayOptions:
    active = active_plan_day(db, user_id, weekday)
    if active.plan_day is None:
        raise no_plan_day_error()
    # Not compared with the server's date: a user ahead of UTC can have saved with
    # tomorrow's date, and must see that choice now.
    saved_by_slot = weekly_choices(db, user_id, weekday)
    return build_options(
        db,
        user_id,
        active.plan_day,
        saved_by_slot,
        overridden=set(),
        uploaded_at=active.uploaded_at,
    )


def weekly_choices(
    db: Session, user_id: int, weekday: int, on: date | None = None
) -> dict[Slot, SavedChoices]:
    """Read the weekly plan in effect on a date, or the latest one without a date."""
    latest = (
        select(
            WeeklyDefault.meal,
            WeeklyDefault.category,
            func.max(WeeklyDefault.valid_from).label("valid_from"),
        )
        .where(WeeklyDefault.user_id == user_id, WeeklyDefault.weekday == weekday)
        .group_by(WeeklyDefault.meal, WeeklyDefault.category)
    )
    if on is not None:
        latest = latest.where(WeeklyDefault.valid_from <= on)
    in_effect = latest.subquery()
    defaults = db.scalars(
        select(WeeklyDefault)
        .join(
            in_effect,
            and_(
                WeeklyDefault.meal == in_effect.c.meal,
                WeeklyDefault.category == in_effect.c.category,
                WeeklyDefault.valid_from == in_effect.c.valid_from,
            ),
        )
        .where(WeeklyDefault.user_id == user_id, WeeklyDefault.weekday == weekday)
        .order_by(WeeklyDefault.id)
    )
    return {
        (default.meal, default.category): SavedChoices.from_row(default)
        for default in defaults
    }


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


def _today() -> date:
    return datetime.now(UTC).date()
