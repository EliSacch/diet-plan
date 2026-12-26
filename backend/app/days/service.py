from collections.abc import Sequence
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.days.slots import (
    SavedChoices,
    Slot,
    add_dropped_categories,
    build_options,
    no_plan_day_error,
    not_in_plan_error,
    offered_values,
    option_values,
    plan_slots,
    slots_in,
    wait_for_other_saves,
)
from app.diet.service import active_plan_day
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
    active = active_plan_day(db, user_id, target_date.weekday())
    overrides = {
        (saved.meal, saved.category): SavedChoices.from_row(saved)
        for saved in _day_overrides(db, user_id, target_date)
    }
    # A saved category wins over the weekly plan, even when it was cleared.
    saved_by_slot = {
        **weekly_choices(db, user_id, target_date.weekday(), on=target_date),
        **overrides,
    }

    plan_day = active.plan_day
    before_upload = _is_before_upload(target_date, active.uploaded_at)
    if before_upload:
        # Keep showing what the date had, even if the current diet dropped it.
        plan_day = add_dropped_categories(
            plan_day,
            [
                slot
                for slot, saved in saved_by_slot.items()
                if saved.choices or slot in overrides
            ],
        )
    if plan_day is None:
        raise no_plan_day_error()
    return build_options(
        db,
        user_id,
        plan_day,
        saved_by_slot,
        overridden=set(overrides),
        uploaded_at=None if before_upload else active.uploaded_at,
    )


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
    slot = (meal, category)
    try:
        wait_for_other_saves(db, user_id)
        try:
            active = active_plan_day(db, user_id, target_date.weekday())
        except AppError:
            raise not_in_plan_error() from None
        before_upload = _is_before_upload(target_date, active.uploaded_at)
        saved = db.scalar(
            select(DayOverride).where(
                DayOverride.user_id == user_id,
                DayOverride.date == target_date,
                DayOverride.meal == meal,
                DayOverride.category == category,
            )
        )
        weekly = weekly_choices(db, user_id, target_date.weekday(), on=target_date).get(
            slot
        )
        default = weekly.choices if weekly is not None else []
        shown_before_upload = before_upload and bool(default)
        if (
            saved is None
            and slot not in slots_in(active.plan_day)
            and not shown_before_upload
        ):
            raise not_in_plan_error()

        values = [choice.model_dump() for choice in choices or []]
        picked = [OptionValues.model_validate(value) for value in values]
        # Choices equal to the weekly plan aren't saved, so the date keeps following it.
        # The exception is a weekly choice to review: saving it confirms it for this
        # date, which only a row of its own can record.
        follows_weekly_plan = _same_choices(picked, default) and not (
            weekly is not None
            and not before_upload
            and weekly.needs_review(
                offered_values(db, user_id, active.plan_day, slot), active.uploaded_at
            )
        )
        overridden = choices is not None and not follows_weekly_plan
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


def _is_before_upload(target_date: date, uploaded_at: datetime) -> bool:
    # The day of the upload already follows the new diet.
    return target_date < uploaded_at.date()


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
