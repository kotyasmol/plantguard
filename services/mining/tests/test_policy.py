import pytest
from plantguard_mining import (
    AssessmentSignals,
    Evidence,
    IdentificationCandidate,
    RiskLevel,
    evaluate,
)


def test_custom_ranges_include_boundary_and_can_relax_defaults():
    signals = AssessmentSignals(
        identification=[], visual_findings=[], text_findings=[], species_confirmed=True,
        image_analyzable=True, text_analyzable=True, humidity_pct=15, humidity_min=15,
        temperature_c=36, temperature_max=36,
    )
    assert evaluate(signals).risk is RiskLevel.LOW


def test_temperature_alone_gives_an_action():
    decision = evaluate(AssessmentSignals(
        identification=[], visual_findings=[], text_findings=[], species_confirmed=True,
        image_analyzable=True, text_analyzable=True, temperature_c=24, temperature_max=23,
    ))
    assert decision.risk is RiskLevel.MODERATE
    assert "температуру" in decision.recommended_actions[0]


def test_low_identification_confidence_requires_confirmation():
    assessment = evaluate(
        AssessmentSignals(
            identification=[
                IdentificationCandidate("ficus-benjamina", "Фикус Бенджамина", 0.62)
            ],
            visual_findings=[],
            text_findings=[],
        )
    )

    assert assessment.requires_species_confirmation is True
    assert assessment.risk is RiskLevel.UNDETERMINED


def test_extreme_humidity_and_multiple_findings_produce_high_risk():
    assessment = evaluate(
        AssessmentSignals(
            identification=[
                IdentificationCandidate("ficus-benjamina", "Фикус Бенджамина", 0.91)
            ],
            visual_findings=[Evidence("leaf-yellowing", 0.82, "image")],
            text_findings=[Evidence("recent-leaf-drop", 0.76, "text")],
            humidity_pct=91,
        )
    )

    assert assessment.risk is RiskLevel.HIGH
    assert assessment.requires_species_confirmation is False
    steps = assessment.recommended_actions
    assert "мокрый" in steps[0]
    assert "просох" in steps[1]
    assert "паутинка" in steps[2]
    assert "через 3 дня" in steps[3]


def test_incomparable_photos_request_another_photo():
    assessment = evaluate(
        AssessmentSignals(
            identification=[],
            visual_findings=[],
            text_findings=[],
            photos_comparable=False,
        )
    )

    assert assessment.requires_more_data is True
    assert any("Повторить фотографию" in action for action in assessment.recommended_actions)


def test_invalid_confidence_is_rejected():
    with pytest.raises(ValueError, match="confidence"):
        evaluate(
            AssessmentSignals(
                identification=[IdentificationCandidate("unknown", "Неизвестно", 1.1)],
                visual_findings=[],
                text_findings=[],
            )
        )


def test_complete_healthy_signals_produce_low_risk():
    assessment = evaluate(
        AssessmentSignals(
            identification=[],
            visual_findings=[],
            text_findings=[],
            species_confirmed=True,
            image_analyzable=True,
            text_analyzable=True,
        )
    )

    assert assessment.risk is RiskLevel.LOW
    assert assessment.requires_more_data is False


def test_disjoint_image_and_text_findings_request_clarification():
    assessment = evaluate(
        AssessmentSignals(
            identification=[],
            visual_findings=[Evidence("leaf-yellowing", 0.84, "image")],
            text_findings=[Evidence("leaf-dark-spots", 0.90, "text")],
            species_confirmed=True,
            image_analyzable=True,
            text_analyzable=True,
        )
    )

    assert assessment.conflicting_evidence is True
    assert assessment.requires_more_data is True
    assert any("Уточнить описание" in action for action in assessment.recommended_actions)


def test_worsening_dynamics_raises_risk_without_claiming_a_diagnosis():
    assessment = evaluate(
        AssessmentSignals(
            identification=[],
            visual_findings=[Evidence("leaf-yellowing", 0.84, "image")],
            text_findings=[],
            species_confirmed=True,
            image_analyzable=True,
            text_analyzable=True,
            dynamics_trend="worsening",
        )
    )

    assert assessment.risk is RiskLevel.MODERATE
    assert all("болезн" not in action.lower() for action in assessment.recommended_actions)
