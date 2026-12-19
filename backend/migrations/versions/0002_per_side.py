"""per_side on exercises, right_duration_seconds on set_logs

Revision ID: 0002
Revises: 0001
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: Union[str, Sequence[str], None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # server_default fills existing rows; false matches the phone's backfill, so nothing re-syncs.
    with op.batch_alter_table("exercises") as batch:
        batch.add_column(sa.Column("per_side", sa.Boolean(), nullable=False, server_default="0"))
    with op.batch_alter_table("set_logs") as batch:
        batch.add_column(sa.Column("right_duration_seconds", sa.Integer(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("set_logs") as batch:
        batch.drop_column("right_duration_seconds")
    with op.batch_alter_table("exercises") as batch:
        batch.drop_column("per_side")
