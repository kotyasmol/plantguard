from datetime import datetime, timezone
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import Plant, User, get_session
from .database.models import EnvironmentReading, PlantAlert, ReadingCorrection
from .events import source_reading_id
from .schemas import EnvironmentReadingResult, PlantAlertResult
from .security import get_current_user

router = APIRouter(prefix="/api/v1/alerts", tags=["alerts"])


def owner_alerts(owner_id: UUID):
    return select(PlantAlert).join(Plant).where(Plant.owner_id == owner_id)


def alert_results(session: Session, alerts: list[PlantAlert]) -> list[PlantAlertResult]:
    by_reading = {}
    for alert in alerts:
        reading_id = source_reading_id(alert.event_id)
        if reading_id is not None:
            by_reading[reading_id] = alert
    readings = {}
    original = {}
    if by_reading:
        for item, first in session.execute(select(EnvironmentReading, ReadingCorrection).outerjoin(
            ReadingCorrection, (ReadingCorrection.reading_id == EnvironmentReading.id)
            & (ReadingCorrection.revision == 1),
        ).where(
            EnvironmentReading.id.in_(by_reading)
        )):
            if item.plant_id == by_reading[item.id].plant_id:
                alert = by_reading[item.id]
                readings[alert.id] = EnvironmentReadingResult.model_validate(item)
                if first is not None:
                    value = (first.humidity_pct if alert.alert_code.startswith("humidity")
                             else first.temperature_c)
                    original[alert.id] = float(value) if value is not None else None
    return [PlantAlertResult.model_validate(alert).model_copy(
        update={"reading": readings.get(alert.id), "original_value": original.get(alert.id)}
    ) for alert in alerts]


@router.get("", response_model=list[PlantAlertResult])
def list_alerts(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[Session, Depends(get_session)],
    unread: bool = False,
) -> list[PlantAlertResult]:
    query = owner_alerts(current_user.id)
    if unread:
        query = query.where(PlantAlert.acknowledged_at.is_(None))
    alerts = session.scalars(query.order_by(PlantAlert.occurred_at.desc(), PlantAlert.id.desc()))
    return alert_results(session, list(alerts))


@router.post("/{alert_id}/acknowledge", response_model=PlantAlertResult)
def acknowledge_alert(
    alert_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[Session, Depends(get_session)],
) -> PlantAlertResult:
    query = owner_alerts(current_user.id).where(PlantAlert.id == alert_id)
    alert = session.scalar(query.with_for_update(of=PlantAlert))
    if alert is None:
        raise HTTPException(status_code=404, detail="Уведомление не найдено")
    if alert.acknowledged_at is None:
        alert.acknowledged_at = datetime.now(timezone.utc)
    session.flush()
    session.refresh(alert)
    result = alert_results(session, [alert])[0]
    session.commit()
    return result
