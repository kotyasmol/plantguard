"""Save the species suggestions reviewed with an observation."""

import sqlalchemy as sa
from alembic import op

revision = "0009_observation_identification"
down_revision = "0008_reading_corrections"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("observations", sa.Column("identification", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("observations", "identification")
