"""Code shared by the choices saved for a date and the weekly plan."""

from collections.abc import Mapping

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.category_preferences.service import multi_select_categories
from app.core.exceptions import AppError
from app.diet.service import active_plan_day
from app.models.custom_option import CustomOption
from app.models.user import User
from app.schemas.day import (
    CustomOptionValues,
    DayOptions,
    DayOptionsCategory,
    DayOptionsMeal,
    OptionValues,
)
from app.schemas.diet_plan import PlanDay, PlanOption

type Slot = tuple[str, str]
type Values = tuple[str, float | None, str | None]


def build_options(
    db: Session,
    user_id: int,
    plan_day: PlanDay,
    choices_by_slot: Mapping[Slot, list[OptionValues]],
    overridden: set[Slot],
) -> DayOptions:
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
            choices = choices_by_slot.get(slot, [])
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
                    overridden=slot in overridden,
                    multi_select=category.category in multi_select,
                )
            )
        meals.append(DayOptionsMeal(meal=meal.meal, categories=categories))
    return DayOptions(day=plan_day.day, meals=meals)


def plan_day_for(db: Session, user_id: int, weekday: int) -> PlanDay:
    plan_day = active_plan_day(db, user_id, weekday)
    if plan_day is None:
        raise AppError(
            404, "not_found", "No options for this day in the active diet plan"
        )
    return plan_day


def plan_slots(db: Session, user_id: int, weekday: int) -> set[Slot]:
    try:
        plan_day = plan_day_for(db, user_id, weekday)
    except AppError:
        return set()
    return {
        (meal.meal, category.category)
        for meal in plan_day.meals
        for category in meal.categories
    }


def not_in_plan_error() -> AppError:
    return AppError(
        422, "validation_error", "Not a meal and category of the active diet plan"
    )


def wait_for_other_saves(db: Session, user_id: int) -> None:
    """Make saves for one user run one at a time, until the end of the transaction.

    Otherwise two saves of the same category could both insert a row and break the
    unique constraint.
    """
    db.execute(
        select(User.id).where(User.id == user_id).with_for_update(key_share=True)
    )


def _option_values(option: PlanOption | OptionValues) -> Values:
    return (option.name, option.amount, option.unit)
