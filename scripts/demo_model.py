"""Run the packaged vision model in the app image with networking disabled."""

import hashlib
from importlib.resources import files
from pathlib import Path

from plantguard_mining import NeuralPlantIdentifier

model = NeuralPlantIdentifier()
weights = files("plantguard_mining").joinpath("models/species-head.npz")
print("Версия:", model.model_version)
print("SHA-256 весов:", hashlib.sha256(weights.read_bytes()).hexdigest())
print(f"MobileNetV2 → {model.w1.shape[0]} → ReLU({model.w1.shape[1]}) → {model.w2.shape[1]}")
photo = Path("/workspace/web-dist/plant-background.jpg")
outcome = model.identify_path(photo)
print("Снимок:", photo.name)
print("Результат:", "вид предложен" if outcome.recognized else "нужно уточнение")
for candidate in outcome.candidates[:3]:
    print(f"{candidate.display_name}: {candidate.confidence:.1%}")
