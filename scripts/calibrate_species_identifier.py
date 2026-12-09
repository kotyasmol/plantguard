"""Fit one confidence temperature on validation, then evaluate the locked test split."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from dataset_registry import ALL_LABELS, load_manifest
from plantguard_mining.identification import KnnPlantIdentifier, calibrated_scores, image_features
from train_species_identifier import MANIFEST_PATH, MODEL_PATH, macro_metrics, prepare_images

REPORT = Path("datasets/plantguard-v1/calibration-report.json")
CONFIG = MODEL_PATH.with_name("species-calibration.json")
Sample = tuple[str, dict[str, float]]


def brier(samples: list[Sample], temperature: float) -> float:
    loss = 0.0
    for truth, raw in samples:
        scores = calibrated_scores(raw, temperature)
        loss += sum((scores.get(label, 0) - (label == truth)) ** 2 for label in ALL_LABELS)
    return loss / len(samples)


def fit_temperature(samples: list[Sample]) -> float:
    # Decide on validation alone. Prefer the identity transform on ties.
    grid = sorted((step / 100 for step in range(50, 201)), key=lambda t: abs(t - 1))
    return min(grid, key=lambda temperature: brier(samples, temperature))


def evaluate(samples: list[Sample], temperature: float, threshold: float) -> dict:
    bins = [[] for _ in range(10)]
    expected, predicted = [], []
    for truth, raw in samples:
        winner = max(raw, key=raw.get)
        confidence = calibrated_scores(raw, temperature)[winner]
        bins[min(9, int(confidence * 10))].append(confidence - (winner == truth))
        expected.append(truth)
        predicted.append(winner if raw[winner] >= threshold else "unknown")
    metrics = macro_metrics(expected, predicted)
    return {
        "samples": len(samples),
        "top_label_ece_10_bins": round(sum(abs(sum(bucket)) for bucket in bins) / len(samples), 4),
        "multiclass_brier": round(brier(samples, temperature), 4),
        "macro_f1": metrics["macro_f1"],
        "accuracy": metrics["accuracy"],
        "unknown_recall": metrics["per_class"]["unknown"]["recall"],
    }


def main() -> None:
    records = load_manifest(MANIFEST_PATH)
    model = KnnPlantIdentifier.from_path(MODEL_PATH)
    digest = hashlib.sha256(MODEL_PATH.read_bytes().replace(b"\r\n", b"\n")).hexdigest()

    def collect(split: str) -> list[Sample]:
        rows = [r for r in records if r["split"] == split]
        paths = prepare_images(rows)
        return [(r["label"], model.scores_for_features(image_features(paths[r["sample_id"]])))
                for r in rows]

    validation = collect("validation")
    temperature = fit_temperature(validation)
    test = collect("test")
    config = {"model_version": model.model_version + "-cal1", "sha256": digest,
              "temperature": temperature}
    report = {
        **config, "base_model": model.model_version, "selection": "minimum validation Brier score",
        "recognition_threshold_raw": model.recognition_threshold,
        **{split: {name: evaluate(samples, t, model.recognition_threshold)
                   for name, t in [("before", 1.0), ("after", temperature)]}
           for split, samples in [("validation", validation), ("test", test)]},
    }
    for path, data in [(REPORT, report), (CONFIG, config)]:
        path.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
