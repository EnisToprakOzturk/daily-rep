"""main_muscles and helper_muscles on exercises

Revision ID: 0003
Revises: 0002
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: Union[str, Sequence[str], None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # WHY only the missing ones: SQLite keeps the first column if the PC loses power before the second. Adding it
    # again would then fail on every start, and the updater can't repair that (the revision never moved).
    existing = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("exercises")}
    for name in ("main_muscles", "helper_muscles"):
        if name not in existing:
            # server_default fills existing rows; '' matches the phone's default, so nothing re-syncs.
            op.add_column("exercises", sa.Column(name, sa.String(), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("exercises") as batch:
        batch.drop_column("helper_muscles")
        batch.drop_column("main_muscles")
