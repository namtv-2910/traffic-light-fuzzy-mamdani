from __future__ import annotations

import math
from typing import Any

import numpy as np
from flask import Flask, jsonify, render_template, request

from cnn_traffic import (
    DENSITY_LABELS,
    IMG_SIZE,
    VEHICLE_MAX,
    density_index_for_count,
    generate_traffic_image,
    get_cnn_model,
)
from fuzzy_controller import (
    APPROACHES,
    INPUT_MAX,
    INPUT_MIN,
    evaluate,
    evaluate_intersection,
    membership_figure,
    surface_figure,
)


def create_app() -> Flask:
    app = Flask(__name__)

    @app.get("/")
    def index():
        return render_template("index.html")

    @app.post("/api/calculate")
    def calculate():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify(error="Nội dung yêu cầu phải là JSON hợp lệ."), 400

        return evaluate_payload(data)

    @app.post("/api/intersection")
    def intersection():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify(error="Nội dung yêu cầu phải là JSON hợp lệ."), 400

        raw_vehicles = data.get("vehicles")
        if not isinstance(raw_vehicles, dict):
            return jsonify(error="Thiếu dữ liệu xe theo từng hướng.", field="vehicles"), 400

        vehicles: dict[str, dict[str, int]] = {}
        for approach in APPROACHES:
            raw_approach = raw_vehicles.get(approach)
            if not isinstance(raw_approach, dict):
                return jsonify(error=f"Thiếu dữ liệu xe hướng {approach}.", field=f"vehicles.{approach}"), 400

            counts: dict[str, int] = {}
            for kind, label in (("total", "tổng số xe"), ("left", "xe rẽ trái"), ("right", "xe rẽ phải")):
                raw = raw_approach.get(kind)
                try:
                    if isinstance(raw, bool) or raw is None or raw == "":
                        raise ValueError
                    value = float(raw)
                except (TypeError, ValueError):
                    return jsonify(
                        error=f"{label.capitalize()} hướng {approach}: vui lòng nhập số nguyên từ 0 đến 50.",
                        field=f"vehicles.{approach}.{kind}",
                    ), 400
                if not math.isfinite(value) or not value.is_integer() or value < INPUT_MIN or value > INPUT_MAX:
                    return jsonify(
                        error=f"{label.capitalize()} hướng {approach} phải là số nguyên từ 0 đến 50.",
                        field=f"vehicles.{approach}.{kind}",
                    ), 400
                counts[kind] = int(value)

            if counts["left"] + counts["right"] > counts["total"]:
                return jsonify(
                    error=f"Số xe rẽ trái và rẽ phải hướng {approach} không được vượt quá tổng số xe.",
                    field=f"vehicles.{approach}",
                ), 400
            counts["straight"] = counts["total"] - counts["left"] - counts["right"]
            vehicles[approach] = counts

        return jsonify(evaluate_intersection(vehicles))

    @app.get("/api/charts")
    def charts():
        return jsonify(
            membership=membership_figure().to_json(),
            surface=surface_figure().to_json(),
        )

    @app.get("/api/cnn/status")
    def cnn_status():
        model = get_cnn_model()
        return jsonify(
            architecture=model.architecture_info(),
            param_count=model.param_count(),
            labels=list(DENSITY_LABELS),
            metrics=model.last_history,
        )

    @app.post("/api/cnn/train")
    def cnn_train():
        data = request.get_json(silent=True)
        if data is None:
            data = {}
        if not isinstance(data, dict):
            return jsonify(error="Nội dung yêu cầu phải là JSON hợp lệ."), 400

        try:
            epochs = int(data.get("epochs", 18))
            lr = float(data.get("learning_rate", 0.005))
            num_samples = int(data.get("num_samples", 180))
            seed = int(data.get("seed", 42))
        except (TypeError, ValueError):
            return jsonify(error="Tham số huấn luyện không hợp lệ."), 400

        if not (5 <= epochs <= 50):
            return jsonify(error="Số epochs phải nằm trong khoảng 5–50."), 400
        if not (math.isfinite(lr) and 0.0005 <= lr <= 0.05):
            return jsonify(error="Learning rate phải nằm trong khoảng 0.0005–0.05."), 400
        if not (60 <= num_samples <= 450):
            return jsonify(error="Số mẫu dữ liệu phải nằm trong khoảng 60–450."), 400

        model = get_cnn_model()
        summary = model.train(epochs=epochs, lr=lr, batch_size=24, num_samples=num_samples, seed=seed)
        model.save_weights()
        return jsonify(
            architecture=model.architecture_info(),
            param_count=model.param_count(),
            labels=list(DENSITY_LABELS),
            metrics=summary,
        )

    @app.post("/api/cnn/sample")
    def cnn_sample():
        data = request.get_json(silent=True) or {}
        if not isinstance(data, dict):
            return jsonify(error="Nội dung yêu cầu phải là JSON hợp lệ."), 400

        model = get_cnn_model()
        mode = data.get("mode", "single")

        if mode == "intersection":
            preset_counts = data.get("counts")
            if isinstance(preset_counts, dict):
                counts = {}
                for approach in APPROACHES:
                    try:
                        val = int(preset_counts.get(approach, 20))
                    except (TypeError, ValueError):
                        return jsonify(error=f"Số xe mẫu hướng {approach} không hợp lệ."), 400
                    counts[approach] = max(0, min(VEHICLE_MAX, val))
            else:
                rng_gen = np.random.default_rng()
                counts = {approach: int(rng_gen.integers(2, 48)) for approach in APPROACHES}

            seed_base = int(data.get("seed", int(np.random.default_rng().integers(1, 100000))))
            approaches_out: dict[str, Any] = {}
            vehicles_payload: dict[str, dict[str, int]] = {}
            for idx, approach in enumerate(APPROACHES):
                true_cnt = counts[approach]
                img = generate_traffic_image(true_cnt, rng=np.random.default_rng(seed_base + idx * 13))
                pred = model.predict(img, include_maps=False)
                pred["true_vehicles"] = true_cnt
                pred["true_class"] = DENSITY_LABELS[density_index_for_count(true_cnt)]
                approaches_out[approach] = pred
                vehicles_payload[approach] = {
                    "total": pred["estimated_turns"]["total"],
                    "left": pred["estimated_turns"]["left"],
                    "right": pred["estimated_turns"]["right"],
                }
            return jsonify(approaches=approaches_out, vehicles=vehicles_payload)

        # Single camera sample
        density = data.get("density")
        if density in DENSITY_LABELS:
            ranges = {"Thưa": (2, 16), "Vừa": (20, 30), "Đông": (34, 48)}
            lo, hi = ranges[density]
            true_cnt = int(np.random.default_rng().integers(lo, hi + 1))
        else:
            try:
                true_cnt = int(data.get("vehicle_count", 22))
            except (TypeError, ValueError):
                return jsonify(error="Số lượng xe mẫu không hợp lệ."), 400
            if not (0 <= true_cnt <= VEHICLE_MAX):
                return jsonify(error=f"Số lượng xe mẫu phải từ 0 đến {VEHICLE_MAX}."), 400

        seed = int(data.get("seed", int(np.random.default_rng().integers(1, 100000))))
        img = generate_traffic_image(true_cnt, rng=np.random.default_rng(seed))
        result = model.predict(img, include_maps=True)
        result["true_vehicles"] = true_cnt
        result["true_class"] = DENSITY_LABELS[density_index_for_count(true_cnt)]
        return jsonify(result)

    @app.post("/api/cnn/predict")
    def cnn_predict():
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or "image" not in data:
            return jsonify(error="Thiếu dữ liệu ảnh đầu vào cho CNN."), 400

        arr, err = _parse_cnn_image(data["image"])
        if err is not None:
            return jsonify(error=err), 400

        model = get_cnn_model()
        return jsonify(model.predict(arr, include_maps=True))

    @app.post("/api/cnn/predict-intersection")
    def cnn_predict_intersection():
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or not isinstance(data.get("images"), dict):
            return jsonify(error="Thiếu bộ 4 ảnh camera cho các hướng giao lộ."), 400

        raw_images = data["images"]
        model = get_cnn_model()
        approaches_out: dict[str, Any] = {}
        vehicles_payload: dict[str, dict[str, int]] = {}

        for approach in APPROACHES:
            if approach not in raw_images:
                return jsonify(error=f"Thiếu ảnh camera cho hướng {approach}."), 400
            arr, err = _parse_cnn_image(raw_images[approach])
            if err is not None:
                return jsonify(error=f"Ảnh hướng {approach}: {err}"), 400
            pred = model.predict(arr, include_maps=False)
            approaches_out[approach] = pred
            vehicles_payload[approach] = {
                "total": pred["estimated_turns"]["total"],
                "left": pred["estimated_turns"]["left"],
                "right": pred["estimated_turns"]["right"],
                "straight": pred["estimated_turns"]["straight"],
            }

        fuzzy_schedule = evaluate_intersection(vehicles_payload) if data.get("evaluate", True) else None
        return jsonify(
            approaches=approaches_out,
            vehicles=vehicles_payload,
            intersection=fuzzy_schedule,
        )

    @app.get("/health")
    def health():
        return jsonify(status="ok", service="mamdani-traffic-simulation")

    return app


def _parse_cnn_image(raw_image: Any) -> tuple[np.ndarray | None, str | None]:
    """Validate and convert a JSON pixel matrix into a (32, 32, 3) float32 array."""
    try:
        arr = np.asarray(raw_image, dtype=np.float32)
    except (TypeError, ValueError):
        return None, "Định dạng mảng ảnh không hợp lệ."

    if arr.ndim == 2 and arr.shape == (IMG_SIZE, IMG_SIZE):
        arr = np.stack([arr, arr, arr], axis=-1)
    elif arr.ndim == 3 and arr.shape == (IMG_SIZE, IMG_SIZE, 4):
        arr = arr[:, :, :3]

    if arr.shape != (IMG_SIZE, IMG_SIZE, 3):
        return None, f"Ảnh đầu vào CNN phải có kích thước {IMG_SIZE}×{IMG_SIZE}×3."
    if not np.all(np.isfinite(arr)):
        return None, "Dữ liệu pixel ảnh chứa giá trị không hợp lệ."
    if arr.max() > 1.0:
        arr = arr / 255.0
    return np.clip(arr, 0.0, 1.0), None


def evaluate_payload(data: dict[str, Any]):
    raw_current = data.get("current")
    raw_crossing = data.get("crossing")
    values: dict[str, float] = {}

    for name, raw in (("current", raw_current), ("crossing", raw_crossing)):
        if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
            return jsonify(error=f"{'Hiện tại' if name == 'current' else 'Cắt ngang'}: giá trị không hợp lệ.", field=name), 400
        if isinstance(raw, str):
            raw = raw.strip()
            if not raw:
                return jsonify(error=f"{'Hiện tại' if name == 'current' else 'Cắt ngang'}: không được để trống.", field=name), 400
        try:
            value = float(raw)
        except (TypeError, ValueError):
            return jsonify(error=f"{'Hiện tại' if name == 'current' else 'Cắt ngang'}: phải là số.", field=name), 400
        if value != value or value in (float("inf"), float("-inf")):
            return jsonify(error=f"{'Hiện tại' if name == 'current' else 'Cắt ngang'}: phải là số hữu hạn.", field=name), 400
        if value < INPUT_MIN or value > INPUT_MAX:
            return jsonify(
                error=f"{'Hiện tại' if name == 'current' else 'Cắt ngang'}: phải nằm trong khoảng {INPUT_MIN:g}–{INPUT_MAX:g} xe.",
                field=name,
            ), 400
        values[name] = value

    result = evaluate(values["current"], values["crossing"])
    return jsonify(result)


app = create_app()

if __name__ == "__main__":
    app.run(debug=True)
