"""Keep a versioned audit trail of corrected environment readings."""

import sqlalchemy as sa
from alembic import op

revision = "0008_reading_corrections"
down_revision = "0007_environment_limits"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("environment_readings", sa.Column(
        "revision", sa.Integer(), nullable=False, server_default=sa.text("1"),
    ))
    op.create_table(
        "reading_corrections",
        sa.Column("reading_id", sa.Uuid(), sa.ForeignKey("environment_readings.id",
                  ondelete="CASCADE"), primary_key=True),
        sa.Column("revision", sa.Integer(), primary_key=True),
        sa.Column("temperature_c", sa.Numeric(5, 2)),
        sa.Column("humidity_pct", sa.Numeric(5, 2)),
        sa.Column("reason", sa.String(300)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("reading_corrections")
    op.drop_column("environment_readings", "revision")
