from pathlib import Path

import pytest
from PIL import Image
from plantguard_mining.identification import (
    SPECIES_CATALOG,
    KnnPlantIdentifier,
    NeuralPlantIdentifier,
    calibrated_scores,
    extract_mobilenet_features,
    fit_artifact,
)


def artifact() -> dict[str, object]:
    samples = []
    for label, value in (
        ("monstera_deliciosa", 0.1),
        ("epipremnum_aureum", 0.5),
        ("ficus_elastica", 0.9),
        ("unknown", 0.3),
    ):
        samples.extend((label, [value, value]) for _ in range(3))
    return fit_artifact(
        samples,
        model_version="test-model",
        recognition_threshold=0.6,
        neighbors=3,
    )


def test_knn_scores_are_normalized():
    identifier = KnnPlantIdentifier(artifact())

    scores = identifier.scores_for_features([0.9, 0.9])

    assert sum(scores.values()) == 1.0
    assert max(scores, key=scores.get) == "ficus_elastica"


def test_identifier_returns_top_five_and_recognition_decision(tmp_path: Path, monkeypatch):
    identifier = KnnPlantIdentifier(artifact())
    path = tmp_path / "plant.png"
    Image.new("RGB", (96, 96), color=(20, 100, 20)).save(path)
    monkeypatch.setattr(
        "plantguard_mining.identification.image_features", lambda _path: [0.9, 0.9]
    )

    outcome = identifier.identify_path(path)

    assert outcome.recognized is True
    assert len(outcome.candidates) == 5
    assert outcome.candidates[0].species_code == "ficus_elastica"


def test_unknown_image_is_not_forced_into_supported_species(tmp_path: Path, monkeypatch):
    identifier = KnnPlantIdentifier(artifact())
    path = tmp_path / "unknown.png"
    Image.new("RGB", (96, 96), color=(100, 100, 100)).save(path)
    monkeypatch.setattr(
        "plantguard_mining.identification.image_features", lambda _path: [0.3, 0.3]
    )

    outcome = identifier.identify_path(path)

    assert outcome.recognized is False
    assert len(outcome.candidates) == 5


def test_packaged_calibration_preserves_raw_recognition_decision(monkeypatch, tmp_path):
    identifier = KnnPlantIdentifier.load_default()
    assert identifier.model_version.endswith("-cal1")
    raw = {"ficus_elastica": 0.55, "unknown": 0.45}
    identifier.recognition_threshold = 0.58
    monkeypatch.setattr("plantguard_mining.identification.image_features", lambda _: [])
    monkeypatch.setattr(identifier, "scores_for_features", lambda _: raw)
    scores = calibrated_scores(raw, identifier.temperature)
    assert sum(scores.values()) == pytest.approx(1)
    outcome = identifier.identify_path(tmp_path)
    assert outcome.candidates[0].confidence == pytest.approx(scores["ficus_elastica"], abs=0.0001)
    assert outcome.candidates[0].confidence > identifier.recognition_threshold
    assert not outcome.recognized


def test_local_network_uses_packaged_weights_on_cpu(tmp_path, monkeypatch):
    identifier = NeuralPlantIdentifier()
    path = tmp_path / "frame.png"
    Image.new("RGB", (240, 240), color="forestgreen").save(path)
    monkeypatch.setattr("socket.socket.connect", lambda *_args: pytest.fail("network access"))
    result = identifier.identify_path(path)
    assert result.model_version == "plantguard-mlp-1.0"
    assert len(result.candidates) == 5
    assert len(identifier.labels) == 9
    scores = identifier.scores_for_features([0.0] * 1000)
    assert sum(scores.values()) == pytest.approx(1.0)
    assert "unknown" in scores
    with pytest.raises(ValueError, match="feature vector"):
        identifier.scores_for_features([0.0])


@pytest.mark.parametrize(
    ("leader", "score", "recognized"),
    [("unknown", 0.75, False), ("crassula_ovata", 0.23, False), ("crassula_ovata", 0.24, True)],
)
def test_network_abstains_for_unknown_or_weak_scores(monkeypatch, leader, score, recognized):
    model = NeuralPlantIdentifier()
    monkeypatch.setattr("plantguard_mining.identification.image_features", lambda _: [])
    scores = {label: (1 - score) / (len(model.labels) - 1) for label in model.labels}
    scores[leader] = score
    monkeypatch.setattr(model, "scores_for_features", lambda _: scores)
    outcome = model.identify_path(Path("unused.jpg"))
    assert outcome.recognized is recognized
    assert all(item.species_code in SPECIES_CATALOG for item in outcome.candidates)


def test_catalog_includes_requested_houseplants():
    assert {
        "crassula_ovata",
        "goeppertia_zebrina",
        "dracaena_fragrans",
        "oxalis_triangularis",
        "ficus_benjamina",
    }.issubset(SPECIES_CATALOG)


def test_mobilenet_features_are_l2_normalized():
    model_path = Path(__file__).parents[1] / "src/plantguard_mining/models/mobilenetv2-7.onnx"

    features = extract_mobilenet_features(
        Image.new("RGB", (320, 240), color=(35, 120, 45)), model_path
    )

    assert len(features) == 1000
    assert sum(value * value for value in features) == pytest.approx(1.0, abs=1e-5)
