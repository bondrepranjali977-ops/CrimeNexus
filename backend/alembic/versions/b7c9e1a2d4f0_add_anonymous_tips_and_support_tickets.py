"""add_anonymous_tips_and_support_tickets

Revision ID: b7c9e1a2d4f0
Revises: d23ce5fa3417
Create Date: 2026-12-18 12:35:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "b7c9e1a2d4f0"
down_revision: Union[str, None] = "d23ce5fa3417"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("crime_reports", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("is_anonymous", sa.Boolean(), nullable=False, server_default=sa.false())
        )

    op.create_table(
        "support_tickets",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("ticket_number", sa.String(length=32), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("subject", sa.String(length=160), nullable=False),
        sa.Column("category", sa.String(length=64), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("admin_reply", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("ticket_number"),
    )
    with op.batch_alter_table("support_tickets", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_support_tickets_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_support_tickets_ticket_number"), ["ticket_number"], unique=True)
        batch_op.create_index(batch_op.f("ix_support_tickets_user_id"), ["user_id"], unique=False)


def downgrade() -> None:
    op.drop_table("support_tickets")
    with op.batch_alter_table("crime_reports", schema=None) as batch_op:
        batch_op.drop_column("is_anonymous")
