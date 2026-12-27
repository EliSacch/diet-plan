"""drop daily choices table

Revision ID: q1d8f3a6c2e9
Revises: p3d6f1b8e2a5
Create Date: 2026-12-27 18:54:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "q1d8f3a6c2e9"
down_revision: str | Sequence[str] | None = "p3d6f1b8e2a5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_index("ix_daily_choices_user_date", table_name="daily_choices")
    op.drop_table("daily_choices")


def downgrade() -> None:
    """Downgrade schema."""
    # The dropped rows were a rollback copy. Rebuild the table from the days
    # saved since then, which is what a later downgrade of day_overrides needs.
    op.create_table(
        "daily_choices",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("meal", sa.String(), nullable=False),
        sa.Column("category", sa.String(), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("amount", sa.Float(), nullable=True),
        sa.Column("unit", sa.String(), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_daily_choices_user_date",
        "daily_choices",
        ["user_id", "date"],
    )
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
