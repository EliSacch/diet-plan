"""create weekly defaults table

Revision ID: p3d6f1b8e2a5
Revises: m8c3e5a1d7b9
Create Date: 2026-12-26 17:15:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "p3d6f1b8e2a5"
down_revision: str | Sequence[str] | None = "m8c3e5a1d7b9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "weekly_defaults",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("weekday", sa.Integer(), nullable=False),
        sa.Column("meal", sa.String(), nullable=False),
        sa.Column("category", sa.String(), nullable=False),
        sa.Column("valid_from", sa.Date(), nullable=False),
        sa.Column("choices", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "weekday",
            "meal",
            "category",
            "valid_from",
            name="uq_weekly_defaults_user_weekday_meal_category_valid_from",
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table("weekly_defaults")
