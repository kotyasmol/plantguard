"""Local species identification with frozen MobileNetV2 features."""

from __future__ import annotations

import hashlib
import json
import math
import os
from dataclasses import dataclass
from functools import lru_cache
from importlib.resources import files
from pathlib import Path
from typing import Any

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageFilter

from .policy import IdentificationCandidate


@dataclass(frozen=True)
class SpeciesDefinition:
    code: str
    scientific_name: str
    common_name: str


SPECIES_CATALOG = {
    "monstera_deliciosa": SpeciesDefinition(
        "monstera_deliciosa", "Monstera deliciosa", "Монстера деликатесная"
    ),
    "epipremnum_aureum": SpeciesDefinition(
        "epipremnum_aureum", "Epipremnum aureum", "Эпипремнум золотистый"
    ),
    "ficus_elastica": SpeciesDefinition(
        "ficus_elastica", "Ficus elastica", "Фикус каучуконосный"
    ),
    "crassula_ovata": SpeciesDefinition(
        "crassula_ovata", "Crassula ovata", "Толстянка яйцевидная"
    ),
    "goeppertia_zebrina": SpeciesDefinition(
        "goeppertia_zebrina", "Goeppertia zebrina", "Калатея зебрина"
    ),
    "dracaena_fragrans": SpeciesDefinition(
        "dracaena_fragrans", "Dracaena fragrans", "Драцена душистая"
    ),
    "oxalis_triangularis": SpeciesDefinition(
        "oxalis_triangularis", "Oxalis triangularis", "Кислица треугольная"
    ),
    "ficus_benjamina": SpeciesDefinition(
        "ficus_benjamina", "Ficus benjamina", "Фикус Бенджамина"
    ),
}


@dataclass(frozen=True)
class IdentificationOutcome:
    candidates: tuple[IdentificationCandidate, ...]
    recognized: bool
    model_version: str


def _histogram(values: list[int], bins: int) -> list[float]:
    counts = [0] * bins
    for value in values:
        counts[min(bins - 1, value * bins // 256)] += 1
    total = max(1, len(values))
    return [count / total for count in counts]


def extract_features(image: Image.Image) -> list[float]:
    rgb = image.convert("RGB")
    rgb.thumbnail((96, 96))
    canvas = Image.new("RGB", (96, 96), (127, 127, 127))
    offset = ((96 - rgb.width) // 2, (96 - rgb.height) // 2)
    canvas.paste(rgb, offset)

    pixels = list(canvas.getdata())
    channels = [[pixel[channel] for pixel in pixels] for channel in range(3)]
    hsv_pixels = list(canvas.convert("HSV").getdata())
    hue = [pixel[0] for pixel in hsv_pixels]
    saturation = [pixel[1] for pixel in hsv_pixels]
    value = [pixel[2] for pixel in hsv_pixels]
    edges = list(canvas.convert("L").filter(ImageFilter.FIND_EDGES).getdata())

    features = []
    for channel in channels:
        features.extend(_histogram(channel, 8))
    features.extend(_histogram(hue, 12))
    features.extend(_histogram(saturation, 4))
    features.extend(_histogram(value, 4))
    features.extend(_histogram(edges, 8))

    for y in range(0, 96, 24):
        for x in range(0, 96, 24):
            block = [
                canvas.getpixel((column, row))
                for row in range(y, y + 24)
                for column in range(x, x + 24)
            ]
            excess_green = sum(
                max(0, 2 * green - red - blue) / 510 for red, green, blue in block
            ) / len(block)
            features.append(excess_green)
    return features


def image_features(path: Path) -> list[float]:
    model_override = os.environ.get("PLANTGUARD_MOBILENET_MODEL_PATH")
    model_path = (
        Path(model_override)
        if model_override
        else Path(str(files("plantguard_mining").joinpath("models/mobilenetv2-7.onnx")))
    )
    with Image.open(path) as image:
        return extract_mobilenet_features(image, model_path)


@lru_cache(maxsize=2)
def _mobilenet_session(model_path: str) -> ort.InferenceSession:
    return ort.InferenceSession(model_path, providers=["CPUExecutionProvider"])


def extract_mobilenet_features(image: Image.Image, model_path: Path) -> list[float]:
    """Return ImageNet transfer features from the compact MobileNetV2 model."""

    rgb = image.convert("RGB")
    width, height = rgb.size
    scale = 256 / min(width, height)
    resized = rgb.resize(
        (round(width * scale), round(height * scale)),
        Image.Resampling.BILINEAR,
    )
    left = (resized.width - 224) // 2
    top = (resized.height - 224) // 2
    cropped = resized.crop((left, top, left + 224, top + 224))
    array = np.asarray(cropped, dtype=np.float32) / 255.0
    mean = np.asarray([0.485, 0.456, 0.406], dtype=np.float32)
    standard_deviation = np.asarray([0.229, 0.224, 0.225], dtype=np.float32)
    normalized = (array - mean) / standard_deviation
    batch = np.transpose(normalized, (2, 0, 1))[np.newaxis, ...]
    session = _mobilenet_session(str(model_path))
    output = session.run(None, {session.get_inputs()[0].name: batch})[0]
    vector = np.asarray(output, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(vector))
    if norm > 0:
        vector /= norm
    return vector.astype(float).tolist()


def fit_artifact(
    samples: list[tuple[str, list[float]]],
    *,
    model_version: str,
    recognition_threshold: float,
    neighbors: int = 7,
) -> dict[str, Any]:
    if not samples:
        raise ValueError("at least one training sample is required")
    width = len(samples[0][1])
    if any(len(vector) != width for _, vector in samples):
        raise ValueError("feature vectors have inconsistent lengths")

    means = [sum(vector[index] for _, vector in samples) / len(samples) for index in range(width)]
    scales = []
    for index, mean in enumerate(means):
        variance = sum((vector[index] - mean) ** 2 for _, vector in samples) / len(samples)
        scales.append(max(math.sqrt(variance), 1e-6))

    normalized = [
        {
            "label": label,
            "vector": [round((value - means[i]) / scales[i], 6) for i, value in enumerate(vector)],
        }
        for label, vector in samples
    ]
    return {
        "schema_version": 1,
        "model_version": model_version,
        "neighbors": neighbors,
        "recognition_threshold": recognition_threshold,
        "feature_mean": [round(value, 8) for value in means],
        "feature_scale": [round(value, 8) for value in scales],
        "samples": normalized,
    }


def calibrated_scores(scores: dict[str, float], temperature: float) -> dict[str, float]:
    """Temperature scaling on the nonzero k-NN votes, preserving their ranking."""
    if temperature == 1 or not scores:
        return scores
    weights = {label: score ** (1 / temperature) for label, score in scores.items()}
    total = sum(weights.values())
    return {label: weight / total for label, weight in weights.items()}


class FeaturePlantIdentifier:
    model_version: str
    recognition_threshold: float
    temperature: float = 1.0

    def scores_for_features(self, features: list[float]) -> dict[str, float]:
        raise NotImplementedError

    def identify_path(self, path: Path) -> IdentificationOutcome:
        raw = self.scores_for_features(image_features(path))
        scores = calibrated_scores(raw, self.temperature)
        supported = sorted(
            (
                IdentificationCandidate(
                    code,
                    SPECIES_CATALOG[code].common_name,
                    scores.get(code, 0.0),
                )
                for code in SPECIES_CATALOG
            ),
            key=lambda candidate: candidate.confidence,
            reverse=True,
        )
        top_label, top_score = max(
            raw.items(), key=lambda item: item[1], default=("unknown", 0.0)
        )
        recognized = top_label in SPECIES_CATALOG and top_score >= self.recognition_threshold
        return IdentificationOutcome(
            candidates=tuple(supported[:5]),
            recognized=recognized,
            model_version=self.model_version,
        )

    def identify(self, image: Any) -> IdentificationOutcome:
        return self.identify_path(Path(image.uri))


class KnnPlantIdentifier(FeaturePlantIdentifier):
    def __init__(self, artifact: dict[str, Any]) -> None:
        if artifact.get("schema_version") != 1:
            raise ValueError("unsupported identification model schema")
        self.temperature = 1.0
        self.model_version = str(artifact["model_version"])
        self.neighbors = int(artifact["neighbors"])
        self.recognition_threshold = float(artifact["recognition_threshold"])
        self.means = [float(value) for value in artifact["feature_mean"]]
        self.scales = [float(value) for value in artifact["feature_scale"]]
        self.samples = [
            (str(item["label"]), [float(value) for value in item["vector"]])
            for item in artifact["samples"]
        ]

    @classmethod
    def from_path(cls, path: Path) -> KnnPlantIdentifier:
        return cls(json.loads(path.read_text(encoding="utf-8")))

    @classmethod
    def load_default(cls) -> KnnPlantIdentifier:
        resource = files("plantguard_mining").joinpath(
            "models/species-mobilenet-knn-v2.json"
        )
        raw = resource.read_bytes()
        identifier = cls(json.loads(raw))
        config = resource.parent.joinpath("species-calibration.json")
        if config.is_file():
            calibration = json.loads(config.read_text(encoding="utf-8"))
            if hashlib.sha256(raw.replace(b"\r\n", b"\n")).hexdigest() == calibration["sha256"]:
                identifier.temperature = calibration["temperature"]
                identifier.model_version = calibration["model_version"]
        return identifier

    def scores_for_features(self, features: list[float]) -> dict[str, float]:
        if len(features) != len(self.means):
            raise ValueError("feature vector does not match model")
        normalized = [
            (value - self.means[index]) / self.scales[index]
            for index, value in enumerate(features)
        ]
        distances = []
        for label, reference in self.samples:
            distance = math.sqrt(
                sum((value - reference[index]) ** 2 for index, value in enumerate(normalized))
                / len(normalized)
            )
            distances.append((distance, label))
        votes: dict[str, float] = {}
        for distance, label in sorted(distances)[: self.neighbors]:
            votes[label] = votes.get(label, 0.0) + 1.0 / (distance + 0.05)
        total = sum(votes.values()) or 1.0
        return {label: score / total for label, score in votes.items()}


class NeuralPlantIdentifier(FeaturePlantIdentifier):
    """PlantGuard's trained two-layer head. MobileNetV2 is frozen during fitting."""

    def __init__(self) -> None:
        resource = files("plantguard_mining").joinpath("models/species-head.npz")
        with resource.open("rb") as stream, np.load(stream, allow_pickle=False) as artifact:
            self.model_version = str(artifact["version"].item())
            self.labels = artifact["labels"].tolist()
            self.recognition_threshold = float(artifact["threshold"].item())
            self.logit_temperature = float(artifact["temperature"].item())
            self.mean = artifact["mean"]
            self.scale = artifact["scale"]
            self.w1, self.b1 = artifact["w1"], artifact["b1"]
            self.w2, self.b2 = artifact["w2"], artifact["b2"]
        if self.labels != sorted([*SPECIES_CATALOG, "unknown"]):
            raise ValueError("species labels differ from the trained model")

    def scores_for_features(self, features: list[float]) -> dict[str, float]:
        vector = np.asarray(features, dtype=np.float32)
        if vector.shape != self.mean.shape or not np.isfinite(vector).all():
            raise ValueError("invalid MobileNet feature vector")
        normalized = np.clip((vector - self.mean) / self.scale, -5, 5)
        hidden = np.maximum(0, normalized @ self.w1 + self.b1)
        logits = (hidden @ self.w2 + self.b2) / self.logit_temperature
        weights = np.exp(logits - logits.max())
        return dict(zip(self.labels, (weights / weights.sum()).tolist()))
