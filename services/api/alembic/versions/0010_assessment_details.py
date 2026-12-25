"""Keep the evidence and explanation method with each assessment."""

import sqlalchemy as sa
from alembic import op

revision = "0010_assessment_details"
down_revision = "0009_observation_identification"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("assessments", sa.Column("decision_details", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("assessments", "decision_details")
