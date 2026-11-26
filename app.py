from __future__ import annotations

import math
from typing import Any

from flask import Flask, jsonify, render_template, request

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

    @app.get("/health")
    def health():
        return jsonify(status="ok", service="mamdani-traffic-simulation")

    return app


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
