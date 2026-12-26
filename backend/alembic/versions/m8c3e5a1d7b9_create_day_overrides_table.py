"""create day overrides table

Revision ID: m8c3e5a1d7b9
Revises: k2f7b9d3a6c4
Create Date: 2026-12-26 17:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "m8c3e5a1d7b9"
down_revision: str | Sequence[str] | None = "k2f7b9d3a6c4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "day_overrides",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("meal", sa.String(), nullable=False),
        sa.Column("category", sa.String(), nullable=False),
        sa.Column("choices", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "date",
            "meal",
            "category",
            name="uq_day_overrides_user_date_meal_category",
        ),
    )
    # daily_choices never stored when a day was saved, so updated_at is the time of
    # this copy. The table is kept as a rollback copy.
    op.execute(
        """
        INSERT INTO day_overrides
            (user_id, date, meal, category, choices, updated_at)
        SELECT
            user_id,
            date,
            meal,
            category,
            json_agg(
                json_build_object('name', name, 'amount', amount, 'unit', unit)
                ORDER BY id
            ),
            CURRENT_TIMESTAMP
        FROM daily_choices
        GROUP BY user_id, date, meal, category
        ORDER BY MIN(id)
        """
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Rebuild daily_choices, so days saved after the upgrade are not lost.
    op.execute("DELETE FROM daily_choices")
    op.execute(
        """
        INSERT INTO daily_choices
            (user_id, date, meal, category, name, amount, unit)
        SELECT
            day_overrides.user_id,
            day_overrides.date,
            day_overrides.meal,
            day_overrides.category,
            choice.value ->> 'name',
            CAST(choice.value ->> 'amount' AS DOUBLE PRECISION),
            choice.value ->> 'unit'
        FROM day_overrides
        CROSS JOIN LATERAL json_array_elements(day_overrides.choices)
            WITH ORDINALITY AS choice (value, position)
        ORDER BY day_overrides.id, choice.position
        """
    )
    op.drop_table("day_overrides")
