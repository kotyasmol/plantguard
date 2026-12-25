"""Deterministic policy that combines model signals into a safe assessment."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from enum import Enum


class RiskLevel(str, Enum):
    UNDETERMINED = "undetermined"
    LOW = "low"
    MODERATE = "moderate"
    HIGH = "high"


@dataclass(frozen=True)
class IdentificationCandidate:
    species_code: str
    display_name: str
    confidence: float
    scientific_name: str | None = None
    common_name: str | None = None


@dataclass(frozen=True)
class Evidence:
    code: str
    confidence: float
    source: str


@dataclass(frozen=True)
class AssessmentSignals:
    identification: Sequence[IdentificationCandidate]
    visual_findings: Sequence[Evidence]
    text_findings: Sequence[Evidence]
    species_confirmed: bool = False
    image_analyzable: bool = False
    text_analyzable: bool = False
    humidity_pct: float | None = None
    temperature_c: float | None = None
    photos_comparable: bool | None = None
    dynamics_trend: str | None = None
    environment_alerts: Sequence[str] = ()
    humidity_min: float = 20
    humidity_max: float = 85
    temperature_min: float = 10
    temperature_max: float = 35


@dataclass(frozen=True)
class Assessment:
    risk: RiskLevel
    requires_species_confirmation: bool
    requires_more_data: bool
    evidence: tuple[Evidence, ...]
    recommended_actions: tuple[str, ...]
    conflicting_evidence: bool = False
    missing_inputs: tuple[str, ...] = ()
    policy_version: str = "2.1"


IDENTIFICATION_THRESHOLD = 0.80
FINDING_THRESHOLD = 0.65


def _validated_confidence(value: float) -> float:
    if not 0.0 <= value <= 1.0:
        raise ValueError("confidence must be between 0 and 1")
    return value


YELLOWING_CARE = (
    "Проверьте грунт под поверхностью. Если он мокрый, отложите полив, "
    "слейте воду из поддона и проверьте сливные отверстия.",
    "Если грунт просох на нужную для этого вида глубину и горшок стал легче, "
    "полейте до выхода воды снизу. Слейте излишки.",
    "Осмотрите листья снизу. Если видны мелкие насекомые или паутинка, "
    "отставьте растение от остальных и сфотографируйте участок крупно.",
    "Сравните со снимком через 3 дня. Проверьте, желтеют ли новые листья. "
    "Если грунт остаётся мокрым и листья вянут, осмотрите корни.",
)


def evaluate(signals: AssessmentSignals) -> Assessment:
    """Combine structured signals without allowing a language model to set risk."""

    for candidate in signals.identification:
        _validated_confidence(candidate.confidence)
    for item in (*signals.visual_findings, *signals.text_findings):
        _validated_confidence(item.confidence)

    top_candidate = max(signals.identification, key=lambda item: item.confidence, default=None)
    requires_species_confirmation = not signals.species_confirmed and (
        top_candidate is None or top_candidate.confidence < IDENTIFICATION_THRESHOLD
    )

    accepted_findings = tuple(
        item
        for item in (*signals.visual_findings, *signals.text_findings)
        if item.confidence >= FINDING_THRESHOLD
    )

    humidity_low = signals.humidity_pct is not None and signals.humidity_pct < signals.humidity_min
    humidity_high = signals.humidity_pct is not None and signals.humidity_pct > signals.humidity_max
    temperature_low = (
        signals.temperature_c is not None and signals.temperature_c < signals.temperature_min
    )
    temperature_high = (
        signals.temperature_c is not None and signals.temperature_c > signals.temperature_max
    )
    extreme_environment = any((
        signals.environment_alerts, humidity_low, humidity_high, temperature_low, temperature_high,
    ))

    visual_codes = {
        item.code
        for item in signals.visual_findings
        if item.confidence >= FINDING_THRESHOLD
    }
    text_codes = {
        item.code for item in signals.text_findings if item.confidence >= FINDING_THRESHOLD
    }
    conflicting_evidence = bool(
        signals.image_analyzable
        and signals.text_analyzable
        and visual_codes
        and text_codes
        and visual_codes.isdisjoint(text_codes)
    )
    worsening = signals.dynamics_trend == "worsening"

    if extreme_environment and len(accepted_findings) >= 2:
        risk = RiskLevel.HIGH
    elif worsening and accepted_findings:
        risk = RiskLevel.HIGH if len(accepted_findings) >= 2 else RiskLevel.MODERATE
    elif extreme_environment or accepted_findings:
        risk = RiskLevel.MODERATE
    elif signals.image_analyzable and not requires_species_confirmation:
        risk = RiskLevel.LOW
    else:
        risk = RiskLevel.UNDETERMINED

    yellowing = "leaf-yellowing" in visual_codes | text_codes
    actions = list(YELLOWING_CARE) if yellowing else []
    missing_inputs = []
    if requires_species_confirmation:
        actions.append("Подтвердить вид растения перед видоспецифичной рекомендацией")
        missing_inputs.append("confirmed_species")
    if not signals.image_analyzable:
        actions.append("Добавить чёткую фотографию выбранного листа при рассеянном свете")
        missing_inputs.append("analyzable_photo")
    if signals.photos_comparable is False:
        actions.append("Повторить фотографию при сопоставимом ракурсе и освещении")
    if not yellowing:
        if humidity_high or "humidity_too_high" in signals.environment_alerts:
            actions.append("Проверить влажность субстрата и состояние дренажа")
        if humidity_low or "humidity_too_low" in signals.environment_alerts:
            actions.append("Проверить, требуется ли растению полив")
    if temperature_low or temperature_high or any(
        code.startswith("temperature_") for code in signals.environment_alerts
    ):
        actions.append("Сверить температуру у растения с заданным диапазоном")
    if "leaf-dark-spots" in visual_codes | text_codes:
        actions.append("Осмотреть обе стороны листа и отметить изменение пятен")
    if "leaf-tissue-damage" in visual_codes | text_codes:
        actions.append("Осмотреть повреждённый участок и нижнюю сторону листа")
    if "leaf-drop" in text_codes or "leaf-wilting" in text_codes:
        actions.append("Проверить фактический полив и недавние изменения условий")
    if conflicting_evidence:
        actions.append("Уточнить описание и повторить снимок того же листа")
    if not actions and risk is RiskLevel.UNDETERMINED:
        actions.append("Добавить описание симптомов или дополнительную фотографию")
    if not actions and risk is RiskLevel.LOW:
        actions.append("Продолжить наблюдение и повторить снимок при изменениях")

    unique_actions = tuple(dict.fromkeys(actions))

    return Assessment(
        risk=risk,
        requires_species_confirmation=requires_species_confirmation,
        requires_more_data=(
            risk is RiskLevel.UNDETERMINED
            or signals.photos_comparable is False
            or conflicting_evidence
        ),
        evidence=accepted_findings,
        recommended_actions=unique_actions,
        conflicting_evidence=conflicting_evidence,
        missing_inputs=tuple(missing_inputs),
    )
