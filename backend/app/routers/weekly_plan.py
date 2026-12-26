from typing import Annotated

from fastapi import APIRouter, Path

from app.auth.deps import CurrentUser, DbSession
from app.schemas.day import DayOptions
from app.schemas.weekly_plan import InactiveChoices, WeeklySlot, WeeklySlotInput
from app.weekly_plan.service import (
    get_weekly_options,
    list_inactive_choices,
    save_weekly_slot,
)

router = APIRouter(prefix="/api", tags=["weekly-plan"])

Weekday = Annotated[int, Path(ge=0, le=6, description="0 is Monday")]


# Before /weekly-plan/{weekday}, which would reject "inactive" as a weekday.
@router.get("/weekly-plan/inactive", response_model=list[InactiveChoices])
def read_inactive_choices(user: CurrentUser, db: DbSession) -> list[InactiveChoices]:
    """List the weekly choices whose category is not in the active diet plan.

    They cover all weekdays, and no date from the diet's upload onwards shows them.
    To remove one, save an empty list for it with PUT /weekly-plan/{weekday}/slot.
    One that is not removed is used again if a later diet has its category.
    """
    return list_inactive_choices(db, user.id)


@router.get("/weekly-plan/{weekday}", response_model=DayOptions)
def read_weekly_plan(weekday: Weekday, user: CurrentUser, db: DbSession) -> DayOptions:
    """Return the weekly plan for a weekday, with the options it can pick from.

    The response has the same shape as the options of a date. choices are the ones
    now in the weekly plan, and overridden is always false. needs_review is true when
    a choice is not offered any more and was saved before the diet was uploaded.

    Without an active plan or when the plan has no entry for that weekday, this
    returns 404 with code NOT_FOUND.
    """
    return get_weekly_options(db, user.id, weekday)


@router.put("/weekly-plan/{weekday}/slot", response_model=WeeklySlot)
def put_weekly_slot(
    weekday: Weekday,
    slot: WeeklySlotInput,
    user: CurrentUser,
    db: DbSession,
) -> WeeklySlot:
    """Save one meal and category of the weekly plan, from valid_from onwards.

    Earlier choices are kept for the dates before valid_from. An empty list clears
    the category. Saving again with the same valid_from replaces that save.

    valid_from is the user's current date. It can be at most one day away from the
    server's date in UTC, so the plan for past days can't be rewritten. The meal and
    category must exist for that weekday in the active diet plan. One that the diet
    dropped can only be cleared, if the weekly plan has it. Otherwise, and for the
    same choice twice, this returns 422 with code VALIDATION_ERROR.
    """
    return save_weekly_slot(db, user.id, weekday, slot)
