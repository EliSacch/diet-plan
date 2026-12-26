from datetime import date
from typing import Self

from pydantic import BaseModel, Field, model_validator

from app.diet.limits import MAX_LABEL_LENGTH, MAX_OPTIONS_PER_CATEGORY
from app.schemas.day import OptionValues, SlotChoice, check_no_duplicates


class WeeklySlotInput(BaseModel):
    meal: str = Field(min_length=1, max_length=MAX_LABEL_LENGTH)
    category: str = Field(min_length=1, max_length=MAX_LABEL_LENGTH)
    choices: list[SlotChoice] = Field(max_length=MAX_OPTIONS_PER_CATEGORY)
    valid_from: date

    @model_validator(mode="after")
    def no_duplicate_choices(self) -> Self:
        check_no_duplicates(self.meal, self.category, self.choices)
        return self


class WeeklySlot(BaseModel):
    meal: str
    category: str
    choices: list[OptionValues]
    valid_from: date


class InactiveChoices(BaseModel):
    weekday: int
    meal: str
    category: str
    choices: list[OptionValues]
