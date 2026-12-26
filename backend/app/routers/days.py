from datetime import date

from fastapi import APIRouter

from app.auth.deps import CurrentUser, DbSession
from app.days.service import get_day, get_day_options, save_day, save_day_slot
from app.schemas.day import Day, DayInput, DayOptions, DaySlot, DaySlotInput

router = APIRouter(prefix="/api", tags=["days"])


@router.get("/days/{target_date}/options", response_model=DayOptions)
def read_day_options(
    target_date: date,
    user: CurrentUser,
    db: DbSession,
) -> DayOptions:
    """Return the options a day can pick from, grouped by meal and category.

    The meals and categories come from the weekday of the active diet plan
    matching target_date. A date before the diet was uploaded also keeps the
    categories it had choices for, with no options if the diet dropped them. Each
    category lists:

    - options: the diet plan options.
    - custom_options: the user's custom options for that meal and category.
    - choices: the ones saved for this date, or else the ones the weekly plan had
      in effect on that date.
    - overridden: whether the category was changed for this date. It is true with
      no choices when the category was cleared.
    - current: the choices that match neither options nor custom_options, for
      example after an amount was edited. Otherwise empty.
    - needs_review: whether current has choices saved before the diet was uploaded.
      It is false for dates before the upload, and after the category is saved.
    - multi_select: whether the category allows more than one choice.

    day is empty when only a previous diet had that weekday.

    Without an active plan or when there is nothing to show for that weekday, this
    returns 404 with code NOT_FOUND.
    """
    return get_day_options(db, user.id, target_date)


@router.get("/days/{target_date}", response_model=Day)
def read_day(target_date: date, user: CurrentUser, db: DbSession) -> Day:
    """Return the choices saved for a day.

    A day that was never saved returns an empty list of choices.
    """
    return get_day(db, user.id, target_date)


@router.put("/days/{target_date}", response_model=Day)
def put_day(
    target_date: date,
    day: DayInput,
    user: CurrentUser,
    db: DbSession,
) -> Day:
    """Replace the choices saved for a day.

    A partial day is allowed, and a meal and category can have several choices.
    Each choice's meal and category must exist for
    that weekday in the active diet plan, or already be saved for this date.
    Its name, amount and unit are free, so a choice can be a plan option, a
    custom option, or an edited value. They are copied, so later changes to the
    plan or to custom options do not change the saved day, and saving never
    changes them either.
    A choice for any other meal and category, or the same choice twice, return
    422 with code VALIDATION_ERROR.
    """
    return save_day(db, user.id, target_date, day.choices)


@router.put("/days/{target_date}/slot", response_model=DaySlot)
def put_day_slot(
    target_date: date,
    slot: DaySlotInput,
    user: CurrentUser,
    db: DbSession,
) -> DaySlot:
    """Save one meal and category of a day, leaving the others as they are.

    - A list of choices replaces the ones saved for that meal and category.
    - An empty list clears the category for this date.
    - null goes back to the weekly plan.

    Choices equal to the weekly plan, in any order, are not saved as a change for
    this date, so overridden is false and the date keeps following the weekly plan.
    If the weekly choices need review, saving them confirms them for this date, so
    they are saved as a change.

    The meal and category must exist for that weekday in the active diet plan, or
    already be shown for this date. As when saving a whole day, the name, amount
    and unit of each choice are free and are copied. Any other meal and category,
    the same choice twice, or a missing choices field return 422 with code
    VALIDATION_ERROR.
    """
    return save_day_slot(
        db, user.id, target_date, slot.meal, slot.category, slot.choices
    )
