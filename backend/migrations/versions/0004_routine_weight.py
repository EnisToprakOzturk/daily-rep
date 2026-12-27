"""weight_kg on routine_exercises

Revision ID: 0004
Revises: 0003
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: Union[str, Sequence[str], None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Same power-cut guard as 0003. The rows stay empty on purpose: the phone fills them in, so a weight changed on
    # a phone that still runs the old version is not lost.
    existing = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("routine_exercises")}
    if "weight_kg" not in existing:
        op.add_column("routine_exercises", sa.Column("weight_kg", sa.Float(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("routine_exercises") as batch:
        batch.drop_column("weight_kg")
