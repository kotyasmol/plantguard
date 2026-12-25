"""Fit the PlantGuard neural classifier on frozen local MobileNetV2 outputs."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from dataset_registry import ALL_LABELS, audit_manifest, load_manifest
from plantguard_mining.identification import image_features
from train_species_identifier import MANIFEST_PATH, MODEL_PATH, macro_metrics, prepare_images

LABELS = sorted(ALL_LABELS)
VERSION = "plantguard-mlp-1.0"
WEIGHTS = MODEL_PATH.with_name("species-head.npz")
REPORT = MANIFEST_PATH.with_name("neural-report.json")
SEED = 42


def softmax(values):
    weights = np.exp(values - values.max(axis=1, keepdims=True))
    return weights / weights.sum(axis=1, keepdims=True)


def fit(x, y, validation, targets):
    rng = np.random.default_rng(SEED)
    weights = [
        rng.normal(0, 0.045, (x.shape[1], 64)), np.zeros(64),
        rng.normal(0, 0.125, (64, len(LABELS))), np.zeros(len(LABELS)),
    ]
    first = [np.zeros_like(w) for w in weights]
    second = [np.zeros_like(w) for w in weights]
    best_loss = np.inf
    best_epoch = 0
    step = 0
    sample_weights = (len(y) / (len(LABELS) * y.sum(axis=0))) ** 0.5
    for epoch in range(1, 101):
        order = rng.permutation(len(x))
        for start in range(0, len(x), 32):
            step += 1
            indices = order[start:start + 32]
            inputs = x[indices]
            truth = y[indices]
            w1, b1, w2, b2 = weights
            hidden = np.maximum(0, inputs @ w1 + b1)
            drop = (rng.random(hidden.shape) >= 0.3) / 0.7
            output = softmax((hidden * drop) @ w2 + b2)
            error = (output - truth) * (truth @ sample_weights)[:, None] / len(indices)
            backward = (error @ w2.T) * drop * (hidden > 0)
            gradients = [
                inputs.T @ backward, backward.sum(axis=0),
                (hidden * drop).T @ error, error.sum(axis=0),
            ]
            for i, gradient in enumerate(gradients):
                first[i] = 0.9 * first[i] + 0.1 * gradient
                second[i] = 0.999 * second[i] + 0.001 * gradient ** 2
                rate = 0.003 * np.sqrt(1 - 0.999 ** step) / (1 - 0.9 ** step)
                weights[i] -= rate * first[i] / (np.sqrt(second[i]) + 1e-8)
        logits = np.maximum(0, validation @ w1 + b1) @ w2 + b2
        loss = -np.mean(np.log(softmax(logits)[np.arange(len(targets)), targets] + 1e-12))
        if loss < best_loss:
            best_loss, best_epoch = loss, epoch
            best = [w.copy() for w in weights]
        if epoch - best_epoch >= 12:
            break
    return best, best_epoch


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--features", type=Path, help="Local feature cache for this manifest")
    args = parser.parse_args()
    rows = load_manifest(MANIFEST_PATH)
    if audit_manifest(rows)["errors"]:
        raise ValueError("invalid dataset manifest")
    ids = [row["sample_id"] for row in rows]
    if args.features and args.features.is_file():
        with np.load(args.features, allow_pickle=False) as archive:
            if archive["ids"].tolist() != ids:
                raise ValueError("feature cache does not match the dataset")
            data = archive["features"]
    else:
        photos = prepare_images(rows)
        data = np.asarray([image_features(photos[key]) for key in ids])
        if args.features:
            np.savez(args.features, ids=ids, features=data)
    data = data.astype(np.float32)
    if data.shape != (len(ids), 1000) or not np.isfinite(data).all():
        raise ValueError("malformed feature matrix")
    labels = np.array([LABELS.index(row["label"]) for row in rows])
    splits = np.array([row["split"] for row in rows])
    train, val, test = (splits == name for name in ("train", "validation", "test"))
    mean = data[train].mean(axis=0)
    scale = np.maximum(data[train].std(axis=0), 0.0001)
    data = np.clip((data - mean) / scale, -5, 5)
    parameters, epoch = fit(
        data[train], np.eye(len(LABELS))[labels[train]], data[val], labels[val],
    )
    w1, b1, w2, b2 = (w.astype(np.float32) for w in parameters)

    def logits(mask):
        return np.maximum(0, data[mask] @ w1 + b1) @ w2 + b2

    val_logits = logits(val)
    truth = np.eye(len(LABELS))[labels[val]]
    temperature = min(
        [t / 100 for t in range(50, 401)],
        key=lambda t: np.square(softmax(val_logits / t) - truth).sum(),
    )

    def evaluate(mask, scores, threshold):
        expected = [LABELS[i] for i in labels[mask]]
        predicted = [LABELS[v.argmax()] if v.max() >= threshold else "unknown" for v in scores]
        metrics = macro_metrics(expected, predicted)
        metrics["samples"] = len(expected)
        return metrics

    def calibration_error(scores, targets):
        confidence = scores.max(axis=1)
        correct = scores.argmax(axis=1) == targets
        bins = np.minimum((confidence * 10).astype(int), 9)
        error = 0.0
        for index in range(10):
            mask = bins == index
            if mask.any():
                error += mask.mean() * abs(correct[mask].mean() - confidence[mask].mean())
        return round(float(error), 4)

    val_scores = softmax(val_logits / temperature)
    candidates = [
        (evaluate(val, val_scores, t / 100), t / 100) for t in range(20, 91)
    ]
    validation, threshold = max(candidates, key=lambda pair: pair[0]["macro_f1"])
    validation["ece"] = calibration_error(val_scores, labels[val])
    test_scores = softmax(logits(test) / temperature)
    test_metrics = evaluate(test, test_scores, threshold)
    test_metrics["ece"] = calibration_error(test_scores, labels[test])
    np.savez_compressed(
        WEIGHTS, labels=LABELS, mean=mean, scale=scale, w1=w1, b1=b1, w2=w2, b2=b2,
        threshold=threshold, temperature=temperature, version=VERSION,
    )
    result = {
        "version": VERSION, "seed": SEED, "train": int(train.sum()), "epoch": epoch,
        "architecture": "Frozen MobileNetV2 + Dense(1000,64) + ReLU + Dense(64,9)",
        "trainable_parameters": sum(w.size for w in parameters),
        "sha256": hashlib.sha256(WEIGHTS.read_bytes()).hexdigest(),
        "temperature": temperature, "threshold": threshold, "validation": validation,
        "test": test_metrics,
    }
    REPORT.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    for split in ("validation", "test"):
        print(split, result[split])


if __name__ == "__main__":
    main()
