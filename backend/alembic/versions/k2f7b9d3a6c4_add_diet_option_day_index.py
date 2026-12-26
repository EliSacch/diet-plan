"""add diet option day index

Revision ID: k2f7b9d3a6c4
Revises: h4c9e2a7b1d0
Create Date: 2026-12-26 16:40:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "k2f7b9d3a6c4"
down_revision: str | Sequence[str] | None = "h4c9e2a7b1d0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("diet_options", sa.Column("day_index", sa.Integer(), nullable=True))
    # Rows were inserted in document order, so a day's lowest id gives its position.
    op.execute(
        """
        UPDATE diet_options
        SET day_index = ranked.day_index
        FROM (
            SELECT
                diet_plan_id,
                day,
                ROW_NUMBER() OVER (
                    PARTITION BY diet_plan_id ORDER BY MIN(id)
                ) - 1 AS day_index
            FROM diet_options
            GROUP BY diet_plan_id, day
        ) AS ranked
        WHERE diet_options.diet_plan_id = ranked.diet_plan_id
            AND diet_options.day = ranked.day
        """
    )
    op.alter_column("diet_options", "day_index", nullable=False)
    op.create_index(
        "ix_diet_options_plan_day_index",
        "diet_options",
        ["diet_plan_id", "day_index"],
    )
    op.drop_index("ix_diet_options_plan_day_meal_category", table_name="diet_options")


def downgrade() -> None:
    """Downgrade schema."""
    op.create_index(
        "ix_diet_options_plan_day_meal_category",
        "diet_options",
        ["diet_plan_id", "day", "meal", "category"],
    )
    op.drop_index("ix_diet_options_plan_day_index", table_name="diet_options")
    op.drop_column("diet_options", "day_index")
