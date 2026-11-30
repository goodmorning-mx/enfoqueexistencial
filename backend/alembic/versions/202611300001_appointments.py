"""Add appointment requests and protected hours."""

from alembic import op
import sqlalchemy as sa

revision = "202611300001"
down_revision = "202607150001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "appointment_requests",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tracking_digest", sa.String(64), unique=True, nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("hours", sa.JSON(), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("place", sa.String(300), nullable=False),
        sa.Column("modality", sa.String(12), nullable=False),
        sa.Column("plan", sa.String(12), nullable=False),
        sa.Column("payment", sa.String(24), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('pending', 'confirmed', 'declined', 'cancelled')", name="valid_appointment_status"),
    )
    op.create_index("ix_appointment_requests_day", "appointment_requests", ["day"])
    op.create_table(
        "appointment_occupied_hours",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("hour", sa.Integer(), primary_key=True),
        sa.Column("appointment_id", sa.String(36), sa.ForeignKey("appointment_requests.id"), nullable=False),
        sa.CheckConstraint("hour BETWEEN 15 AND 22", name="valid_occupied_hour"),
    )
    op.create_index("ix_appointment_occupied_hours_appointment_id", "appointment_occupied_hours", ["appointment_id"])


def downgrade() -> None:
    op.drop_table("appointment_occupied_hours")
    op.drop_table("appointment_requests")
