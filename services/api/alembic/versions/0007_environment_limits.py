"""Store optional environment ranges per plant."""

import sqlalchemy as sa
from alembic import op

revision = "0007_environment_limits"
down_revision = "0006_care_intervals"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("plants", sa.Column("environment_limits", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("plants", "environment_limits")
