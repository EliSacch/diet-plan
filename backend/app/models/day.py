from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from app.db.base import Base


class DayOverride(Base):
    """The choices saved for one meal and category on one date."""

    __tablename__ = "day_overrides"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "date",
            "meal",
            "category",
            name="uq_day_overrides_user_date_meal_category",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    date: Mapped[date] = mapped_column(Date)
    meal: Mapped[str] = mapped_column(String)
    category: Mapped[str] = mapped_column(String)
    # [{"name": ..., "amount": ..., "unit": ...}], in the order they were picked.
    choices: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class WeeklyDefault(Base):
    """The weekly plan's choices for one meal and category, from a date onwards.

    A row stays in effect until a later valid_from for the same weekday, meal and
    category. An empty list of choices means the category was cleared.
    """

    __tablename__ = "weekly_defaults"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "weekday",
            "meal",
            "category",
            "valid_from",
            name="uq_weekly_defaults_user_weekday_meal_category_valid_from",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    # 0 is Monday, as in date.weekday() and diet_options.day_index.
    weekday: Mapped[int] = mapped_column(Integer)
    meal: Mapped[str] = mapped_column(String)
    category: Mapped[str] = mapped_column(String)
    valid_from: Mapped[date] = mapped_column(Date)
    # Same shape as DayOverride.choices.
    choices: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
