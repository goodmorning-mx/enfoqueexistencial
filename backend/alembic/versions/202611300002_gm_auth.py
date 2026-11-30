"""Apply the published gm-auth 0.1.5 schema for the owner account."""

from pathlib import Path

from alembic import op
from gm_auth.models import metadata

revision = "202611300002"
down_revision = "202611300001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if op.get_context().dialect.name == "sqlite":
        metadata.create_all(op.get_bind())
        return
    # This SQL is the unchanged 001_auth.sql from the pinned GM Auth release.
    schema = Path(__file__).with_name("gm_auth_0_1_5.sql").read_text(encoding="utf-8")
    for statement in schema.split(";"):
        if statement.strip():
            op.execute(statement.strip())


def downgrade() -> None:
    for table in (
        "gm_auth_audit_events",
        "gm_auth_password_resets",
        "gm_auth_refresh_sessions",
        "gm_auth_memberships",
        "gm_auth_users",
        "gm_auth_organizations",
    ):
        op.drop_table(table)
