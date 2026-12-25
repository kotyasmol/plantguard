"""Deterministic visual-condition baseline for observable leaf findings."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageFilter

from .policy import Evidence

MODEL_VERSION = "visual-rules-1.1"


@dataclass(frozen=True)
class VisualAnalysisOutcome:
    findings: tuple[Evidence, ...]
    analyzable: bool
    model_version: str = MODEL_VERSION


def _internal_gap_ratio(mask: list[bool], width: int, height: int) -> float:
    visited: set[int] = set()
    internal_gap_pixels = 0
    gap_count = 0
    for start, is_plant in enumerate(mask):
        if is_plant or start in visited:
            continue
        stack = [start]
        visited.add(start)
        component_size = 0
        touches_border = False
        while stack:
            index = stack.pop()
            component_size += 1
            x = index % width
            y = index // width
            touches_border = touches_border or x in {0, width - 1} or y in {0, height - 1}
            for neighbor in (index - 1, index + 1, index - width, index + width):
                if neighbor < 0 or neighbor >= len(mask) or neighbor in visited:
                    continue
                neighbor_x = neighbor % width
                if abs(neighbor_x - x) > 1 or mask[neighbor]:
                    continue
                visited.add(neighbor)
                stack.append(neighbor)
        if not touches_border and 20 <= component_size <= len(mask) * 0.045:
            gap_count += 1
            internal_gap_pixels += component_size
    if gap_count < 3:
        return 0.0
    return internal_gap_pixels / max(1, sum(mask) + internal_gap_pixels)


class VisualConditionBaseline:
    """Estimate visible surface changes without inferring their cause."""

    def analyze_path(self, path: Path) -> VisualAnalysisOutcome:
        with Image.open(path) as source:
            image = source.convert("RGB")
        image.thumbnail((512, 512))
        hsv = image.convert("HSV")
        hsv_pixels = list(hsv.getdata())
        plant_mask = [
            18 <= hue <= 125 and saturation >= 35 and value >= 25
            for hue, saturation, value in hsv_pixels
        ]
        plant_pixels = sum(plant_mask)
        coverage = plant_pixels / max(1, len(plant_mask))
        if coverage < 0.08 or min(image.size) < 64:
            return VisualAnalysisOutcome(findings=(), analyzable=False)

        yellow_pixels = sum(
            is_plant and 24 <= hue <= 47 and saturation >= 65 and value >= 100
            for is_plant, (hue, saturation, value) in zip(plant_mask, hsv_pixels)
        )
        yellow_ratio = yellow_pixels / plant_pixels

        # A shadow has low brightness too. Look for compact dark regions surrounded
        # by lighter foliage, and brown discolouration near the plant.
        hue, saturation, value = np.asarray(hsv).transpose(2, 0, 1)
        foliage = np.asarray(plant_mask).reshape(value.shape)
        radius = max(4, round(min(image.size) * 0.14))
        bright = foliage & (value >= 100)
        enclosed = (np.roll(bright, radius, 0) & np.roll(bright, -radius, 0)
                    & np.roll(bright, radius, 1) & np.roll(bright, -radius, 1))
        enclosed[:radius] = enclosed[-radius:] = False
        enclosed[:, :radius] = enclosed[:, -radius:] = False
        dark = foliage & (value < 72) & (hue >= 45) & enclosed
        brown = (hue >= 3) & (hue <= 24) & (saturation >= 50) & (value < 165) & (value >= 28)
        nearby = Image.fromarray(foliage).convert("L").filter(ImageFilter.MaxFilter(15))
        brown &= (np.asarray(nearby) > 0) & enclosed
        dark_ratio = float(dark.sum() + brown.sum()) / plant_pixels

        # Only count repeated bright openings. Shadows, soil and red shoots
        # between overlapping leaves do not constitute missing tissue.
        width, height = image.size
        intact = [leaf or value < 238 or saturation > 20
                  for leaf, (_, saturation, value) in zip(plant_mask, hsv_pixels)]
        gap_ratio = _internal_gap_ratio(intact, width, height)
        findings = []
        if yellow_ratio >= 0.07:
            findings.append(
                Evidence(
                    code="leaf-yellowing",
                    confidence=min(0.99, 0.59 + yellow_ratio),
                    source=f"image:{MODEL_VERSION}",
                )
            )
        if dark_ratio >= 0.02:
            findings.append(
                Evidence(
                    code="leaf-dark-spots",
                    confidence=min(0.99, 0.61 + dark_ratio * 2),
                    source=f"image:{MODEL_VERSION}",
                )
            )
        if gap_ratio >= 0.005:
            findings.append(
                Evidence(
                    code="leaf-tissue-damage",
                    confidence=min(0.95, 0.55 + gap_ratio * 6),
                    source=f"image:{MODEL_VERSION}",
                )
            )
        return VisualAnalysisOutcome(
            findings=tuple(sorted(findings, key=lambda item: item.confidence, reverse=True)),
            analyzable=True,
        )

    def analyze(self, image: Any) -> VisualAnalysisOutcome:
        return self.analyze_path(Path(image.uri))
