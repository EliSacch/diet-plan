from collections.abc import Sequence
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.category_preferences.service import multi_select_categories
from app.core.exceptions import AppError
from app.diet.service import active_plan_day
from app.models.custom_option import CustomOption
from app.models.day import DayOverride
from app.models.user import User
from app.schemas.day import (
    CustomOptionValues,
    Day,
    DayChoice,
    DayOptions,
    DayOptionsCategory,
    DayOptionsMeal,
    DaySlot,
    OptionValues,
    SlotChoice,
)
from app.schemas.diet_plan import PlanDay, PlanOption

type Slot = tuple[str, str]
type Values = tuple[str, float | None, str | None]


def get_day_options(db: Session, user_id: int, target_date: date) -> DayOptions:
    plan_day = _plan_day(db, user_id, target_date)

    custom_by_slot: dict[Slot, list[CustomOptionValues]] = {}
    for row in db.scalars(
        select(CustomOption)
        .where(CustomOption.user_id == user_id)
        .order_by(CustomOption.id)
    ):
        custom_by_slot.setdefault((row.meal, row.category), []).append(
            CustomOptionValues(
                id=row.id, name=row.name, amount=row.amount, unit=row.unit
            )
        )

    saved_by_slot = {
        (saved.meal, saved.category): [
            OptionValues.model_validate(choice) for choice in saved.choices
        ]
        for saved in _day_overrides(db, user_id, target_date)
    }

    multi_select = multi_select_categories(db, user_id)

    meals: list[DayOptionsMeal] = []
    for meal in plan_day.meals:
        categories: list[DayOptionsCategory] = []
        for category in meal.categories:
            slot = (meal.meal, category.category)
            custom_options = custom_by_slot.get(slot, [])
            offered = {_option_values(option) for option in category.options} | {
                _option_values(option) for option in custom_options
            }
            choices = saved_by_slot.get(slot, [])
            current = [
                choice for choice in choices if _option_values(choice) not in offered
            ]
            categories.append(
                DayOptionsCategory(
                    category=category.category,
                    options=category.options,
                    custom_options=custom_options,
                    current=current,
                    choices=choices,
                    overridden=slot in saved_by_slot,
                    multi_select=category.category in multi_select,
                )
            )
        meals.append(DayOptionsMeal(meal=meal.meal, categories=categories))
    return DayOptions(day=plan_day.day, meals=meals)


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
        _wait_for_other_saves(db, user_id)
        allowed = _plan_slots(db, user_id, target_date) | _saved_slots(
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
        _wait_for_other_saves(db, user_id)
        saved = db.scalar(
            select(DayOverride).where(
                DayOverride.user_id == user_id,
                DayOverride.date == target_date,
                DayOverride.meal == meal,
                DayOverride.category == category,
            )
        )
        if saved is None and (meal, category) not in _plan_slots(
            db, user_id, target_date
        ):
            raise AppError(
                422,
                "validation_error",
                "Not a meal and category of the active diet plan",
            )

        values = [choice.model_dump() for choice in choices or []]
        if choices is None:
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
        choices=[OptionValues.model_validate(value) for value in values],
        overridden=choices is not None,
    )


def _wait_for_other_saves(db: Session, user_id: int) -> None:
    """Make saves for one user run one at a time, until the end of the transaction.

    Otherwise two saves of the same day could both insert a category and break the
    unique constraint.
    """
    db.execute(
        select(User.id).where(User.id == user_id).with_for_update(key_share=True)
    )


def _plan_day(db: Session, user_id: int, target_date: date) -> PlanDay:
    plan_day = active_plan_day(db, user_id, target_date.weekday())
    if plan_day is None:
        raise AppError(
            404, "not_found", "No options for this day in the active diet plan"
        )
    return plan_day


def _plan_slots(db: Session, user_id: int, target_date: date) -> set[Slot]:
    try:
        plan_day = _plan_day(db, user_id, target_date)
    except AppError:
        return set()
    return {
        (meal.meal, category.category)
        for meal in plan_day.meals
        for category in meal.categories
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


def _option_values(option: PlanOption | OptionValues) -> Values:
    return (option.name, option.amount, option.unit)
