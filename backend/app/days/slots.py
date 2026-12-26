"""Code shared by the choices saved for a date and the weekly plan."""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Self

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.deps import as_utc
from app.category_preferences.service import multi_select_categories
from app.core.exceptions import AppError
from app.diet.service import active_plan_day
from app.models.custom_option import CustomOption
from app.models.day import DayOverride, WeeklyDefault
from app.models.user import User
from app.schemas.day import (
    CustomOptionValues,
    DayOptions,
    DayOptionsCategory,
    DayOptionsMeal,
    OptionValues,
)
from app.schemas.diet_plan import PlanCategory, PlanDay, PlanMeal, PlanOption

type Slot = tuple[str, str]
type Values = tuple[str, float | None, str | None]


@dataclass(frozen=True)
class SavedChoices:
    choices: list[OptionValues]
    saved_at: datetime

    @classmethod
    def from_row(cls, row: DayOverride | WeeklyDefault) -> Self:
        return cls(
            choices=[OptionValues.model_validate(choice) for choice in row.choices],
            saved_at=as_utc(row.updated_at),
        )

    def needs_review(self, offered: set[Values], uploaded_at: datetime) -> bool:
        """Whether a choice came from an older diet and is not offered any more.

        One saved after the upload was picked on purpose, even if it isn't offered.
        """
        return self.saved_at < uploaded_at and any(
            option_values(choice) not in offered for choice in self.choices
        )


def build_options(
    db: Session,
    user_id: int,
    plan_day: PlanDay,
    saved_by_slot: Mapping[Slot, SavedChoices],
    overridden: set[Slot],
    uploaded_at: datetime | None,
) -> DayOptions:
    """Combine a day of the diet with what the user saved.

    uploaded_at is when the diet was uploaded, or None for a date before that,
    whose choices are never flagged for review.
    """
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
            listed: list[PlanOption | OptionValues] = [
                *category.options,
                *custom_options,
            ]
            offered = {option_values(option) for option in listed}
            saved = saved_by_slot.get(slot)
            choices = saved.choices if saved is not None else []
            current = [
                choice for choice in choices if option_values(choice) not in offered
            ]
            categories.append(
                DayOptionsCategory(
                    category=category.category,
                    options=category.options,
                    custom_options=custom_options,
                    current=current,
                    choices=choices,
                    overridden=slot in overridden,
                    needs_review=(
                        saved is not None
                        and uploaded_at is not None
                        and saved.needs_review(offered, uploaded_at)
                    ),
                    multi_select=category.category in multi_select,
                )
            )
        meals.append(DayOptionsMeal(meal=meal.meal, categories=categories))
    return DayOptions(day=plan_day.day, meals=meals)


def add_dropped_categories(
    plan_day: PlanDay | None, slots: Iterable[Slot]
) -> PlanDay | None:
    """Add the categories of slots that the diet doesn't have, with no options."""
    categories_by_meal = (
        {meal.meal: list(meal.categories) for meal in plan_day.meals}
        if plan_day is not None
        else {}
    )
    for meal, category in slots:
        categories = categories_by_meal.setdefault(meal, [])
        if all(existing.category != category for existing in categories):
            # model_construct skips the rule that a category has options.
            categories.append(
                PlanCategory.model_construct(category=category, options=[])
            )
    if not categories_by_meal:
        return None
    return PlanDay.model_construct(
        day=plan_day.day if plan_day is not None else "",
        meals=[
            PlanMeal.model_construct(meal=meal, categories=categories)
            for meal, categories in categories_by_meal.items()
        ],
    )


def offered_values(
    db: Session, user_id: int, plan_day: PlanDay | None, slot: Slot
) -> set[Values]:
    """Read the options a single meal and category offers."""
    custom_options = db.scalars(
        select(CustomOption).where(
            CustomOption.user_id == user_id,
            CustomOption.meal == slot[0],
            CustomOption.category == slot[1],
        )
    )
    offered = {option_values(option) for option in custom_options}
    for meal in plan_day.meals if plan_day is not None else []:
        for category in meal.categories:
            if (meal.meal, category.category) == slot:
                offered.update(option_values(option) for option in category.options)
    return offered


def plan_slots(db: Session, user_id: int, weekday: int) -> set[Slot]:
    try:
        active = active_plan_day(db, user_id, weekday)
    except AppError:
        return set()
    return slots_in(active.plan_day)


def slots_in(plan_day: PlanDay | None) -> set[Slot]:
    if plan_day is None:
        return set()
    return {
        (meal.meal, category.category)
        for meal in plan_day.meals
        for category in meal.categories
    }


def no_plan_day_error() -> AppError:
    return AppError(404, "not_found", "No options for this day in the active diet plan")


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


def option_values(option: PlanOption | OptionValues | CustomOption) -> Values:
    return (option.name, option.amount, option.unit)
