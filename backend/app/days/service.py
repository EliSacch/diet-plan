from collections.abc import Sequence
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.days.slots import (
    Slot,
    build_options,
    not_in_plan_error,
    option_values,
    plan_day_for,
    plan_slots,
    wait_for_other_saves,
)
from app.models.day import DayOverride
from app.schemas.day import (
    Day,
    DayChoice,
    DayOptions,
    DaySlot,
    OptionValues,
    SlotChoice,
)
from app.weekly_plan.service import weekly_choices


def get_day_options(db: Session, user_id: int, target_date: date) -> DayOptions:
    plan_day = plan_day_for(db, user_id, target_date.weekday())

    saved_by_slot = {
        (saved.meal, saved.category): [
            OptionValues.model_validate(choice) for choice in saved.choices
        ]
        for saved in _day_overrides(db, user_id, target_date)
    }

    # A saved category wins over the weekly plan, even when it was cleared.
    choices_by_slot = {
        **weekly_choices(db, user_id, target_date.weekday(), on=target_date),
        **saved_by_slot,
    }
    return build_options(db, user_id, plan_day, choices_by_slot, set(saved_by_slot))


def get_day(db: Session, user_id: int, target_date: date) -> Day:
    return Day(
        date=target_date,
        choices=[
            DayChoice(meal=saved.meal, category=saved.category, **choice)
            for saved in _day_overrides(db, user_id, target_date)
            for choice in saved.choices
        ],
    )


def save_day(
    db: Session,
    user_id: int,
    target_date: date,
    choices: list[DayChoice],
) -> Day:
    try:
        wait_for_other_saves(db, user_id)
        allowed = plan_slots(db, user_id, target_date.weekday()) | _saved_slots(
            db, user_id, target_date
        )

        picked: dict[Slot, list[dict[str, Any]]] = {}
        for index, choice in enumerate(choices):
            if (choice.meal, choice.category) not in allowed:
                raise AppError(
                    422,
                    "validation_error",
                    f"choices.{index}: not a meal and category of the active diet plan",
                )
            picked.setdefault((choice.meal, choice.category), []).append(
                choice.model_dump(include={"name", "amount", "unit"})
            )

        db.execute(
            delete(DayOverride).where(
                DayOverride.user_id == user_id,
                DayOverride.date == target_date,
            )
        )
        now = datetime.now(UTC)
        db.add_all(
            DayOverride(
                user_id=user_id,
                date=target_date,
                meal=meal,
                category=category,
                choices=values,
                updated_at=now,
            )
            for (meal, category), values in picked.items()
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return get_day(db, user_id, target_date)


def save_day_slot(
    db: Session,
    user_id: int,
    target_date: date,
    meal: str,
    category: str,
    choices: list[SlotChoice] | None,
) -> DaySlot:
    try:
        wait_for_other_saves(db, user_id)
        saved = db.scalar(
            select(DayOverride).where(
                DayOverride.user_id == user_id,
                DayOverride.date == target_date,
                DayOverride.meal == meal,
                DayOverride.category == category,
            )
        )
        if saved is None and (meal, category) not in plan_slots(
            db, user_id, target_date.weekday()
        ):
            raise not_in_plan_error()

        default = weekly_choices(
            db, user_id, target_date.weekday(), on=target_date
        ).get((meal, category), [])
        values = [choice.model_dump() for choice in choices or []]
        picked = [OptionValues.model_validate(value) for value in values]
        # Choices equal to the weekly plan aren't saved, so the date keeps following it.
        overridden = choices is not None and not _same_choices(picked, default)
        if not overridden:
            if saved is not None:
                db.delete(saved)
        elif saved is not None:
            saved.choices = values
            saved.updated_at = datetime.now(UTC)
        else:
            db.add(
                DayOverride(
                    user_id=user_id,
                    date=target_date,
                    meal=meal,
                    category=category,
                    choices=values,
                    updated_at=datetime.now(UTC),
                )
            )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return DaySlot(
        meal=meal,
        category=category,
        choices=picked if overridden else default,
        overridden=overridden,
    )


def _same_choices(first: list[OptionValues], second: list[OptionValues]) -> bool:
    # The order only depends on which checkbox was ticked first.
    return {option_values(choice) for choice in first} == {
        option_values(choice) for choice in second
    }


def _saved_slots(db: Session, user_id: int, target_date: date) -> set[Slot]:
    saved = db.execute(
        select(DayOverride.meal, DayOverride.category).where(
            DayOverride.user_id == user_id,
            DayOverride.date == target_date,
        )
    ).all()
    return {(meal, category) for meal, category in saved}


def _day_overrides(
    db: Session, user_id: int, target_date: date
) -> Sequence[DayOverride]:
    return db.scalars(
        select(DayOverride)
        .where(DayOverride.user_id == user_id, DayOverride.date == target_date)
        .order_by(DayOverride.id)
    ).all()
