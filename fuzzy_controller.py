from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

import numpy as np
import plotly.graph_objects as go
import skfuzzy as fuzz
from skfuzzy import control as ctrl


INPUT_MIN = 0.0
INPUT_MAX = 50.0
OUTPUT_MIN = 10.0
OUTPUT_MAX = 120.0
APPROACHES = ("north", "south", "east", "west")

current = ctrl.Antecedent(np.linspace(INPUT_MIN, INPUT_MAX, 501), "current")
crossing = ctrl.Antecedent(np.linspace(INPUT_MIN, INPUT_MAX, 501), "crossing")
green = ctrl.Consequent(np.linspace(OUTPUT_MIN, OUTPUT_MAX, 551), "green")

# Membership functions: triangular/trapezoidal and consistently partitioned.
current["Thưa"] = fuzz.trapmf(current.universe, [0, 0, 12, 25])
current["Vừa"] = fuzz.trimf(current.universe, [12, 25, 38])
current["Đông"] = fuzz.trapmf(current.universe, [25, 38, 50, 50])
crossing["Thưa"] = fuzz.trapmf(crossing.universe, [0, 0, 12, 25])
crossing["Vừa"] = fuzz.trimf(crossing.universe, [12, 25, 38])
crossing["Đông"] = fuzz.trapmf(crossing.universe, [25, 38, 50, 50])

green["Rất ngắn"] = fuzz.trapmf(green.universe, [10, 10, 18, 32])
green["Ngắn"] = fuzz.trimf(green.universe, [18, 32, 48])
green["Trung bình"] = fuzz.trimf(green.universe, [32, 55, 78])
green["Dài"] = fuzz.trimf(green.universe, [62, 82, 102])
green["Rất dài"] = fuzz.trapmf(green.universe, [82, 102, 120, 120])


@dataclass(frozen=True)
class RuleDefinition:
    name: str
    current: str
    crossing: str
    green: str


RULES = (
    RuleDefinition("Thưa/Thưa → Rất ngắn", "Thưa", "Thưa", "Rất ngắn"),
    RuleDefinition("Thưa/Vừa → Ngắn", "Thưa", "Vừa", "Ngắn"),
    RuleDefinition("Thưa/Đông → Rất ngắn", "Thưa", "Đông", "Rất ngắn"),
    RuleDefinition("Vừa/Thưa → Dài", "Vừa", "Thưa", "Dài"),
    RuleDefinition("Vừa/Vừa → Trung bình", "Vừa", "Vừa", "Trung bình"),
    RuleDefinition("Vừa/Đông → Ngắn", "Vừa", "Đông", "Ngắn"),
    RuleDefinition("Đông/Thưa → Rất dài", "Đông", "Thưa", "Rất dài"),
    RuleDefinition("Đông/Vừa → Dài", "Đông", "Vừa", "Dài"),
    RuleDefinition("Đông/Đông → Trung bình", "Đông", "Đông", "Trung bình"),
)


membership_terms = {
    "Thưa": current["Thưa"],
    "Vừa": current["Vừa"],
    "Đông": current["Đông"],
}
crossing_terms = {
    "Thưa": crossing["Thưa"],
    "Vừa": crossing["Vừa"],
    "Đông": crossing["Đông"],
}
green_terms = {
    "Rất ngắn": green["Rất ngắn"],
    "Ngắn": green["Ngắn"],
    "Trung bình": green["Trung bình"],
    "Dài": green["Dài"],
    "Rất dài": green["Rất dài"],
}

CTRL_RULES = tuple(
    ctrl.Rule(
        current[rule.current] & crossing[rule.crossing],
        green[rule.green],
        label=rule.name,
    )
    for rule in RULES
)
CONTROL_SYSTEM = ctrl.ControlSystem(CTRL_RULES)


def memberships(antecedent: ctrl.Antecedent, value: float) -> dict[str, float]:
    return {
        term: float(fuzz.interp_membership(antecedent.universe, antecedent[term].mf, value))
        for term in ("Thưa", "Vừa", "Đông")
    }


def evaluate(current_value: float, crossing_value: float) -> dict:
    simulation = ctrl.ControlSystemSimulation(CONTROL_SYSTEM)
    simulation.input["current"] = current_value
    simulation.input["crossing"] = crossing_value
    simulation.compute()

    output = float(np.clip(simulation.output["green"], OUTPUT_MIN, OUTPUT_MAX))
    if not np.isfinite(output):
        raise ValueError("Kết quả suy diễn không hữu hạn")

    active_current = memberships(current, current_value)
    active_crossing = memberships(crossing, crossing_value)

    current_active = {k: round(v, 4) for k, v in active_current.items() if v >= 0.01}
    crossing_active = {k: round(v, 4) for k, v in active_crossing.items() if v >= 0.01}

    fired_rules = []
    for rule in RULES:
        strength = min(active_current[rule.current], active_crossing[rule.crossing])
        if strength >= 0.01:
            fired_rules.append(
                {
                    "rule": rule.name,
                    "strength": round(strength, 4),
                    "output": rule.green,
                }
            )

    return {
        "green_seconds": round(output, 1),
        "inputs": {
            "current": round(current_value, 2),
            "crossing": round(crossing_value, 2),
        },
        "active_memberships": {
            "current": current_active,
            "crossing": crossing_active,
        },
        "fired_rules": sorted(fired_rules, key=lambda item: item["strength"], reverse=True),
        "output_range": {"min": OUTPUT_MIN, "max": OUTPUT_MAX},
        "label": "Gợi ý mô phỏng",
    }


def _estimate_axis_delay(demand: float, green_s: float, cycle_s: float) -> float:
    """Estimate average waiting delay (seconds/vehicle) for an axis given demand and signal timing."""
    if demand <= 0:
        return 0.0
    red_s = max(0.0, cycle_s - green_s)
    green_ratio = green_s / max(cycle_s, 1.0)
    # Uniform arrival delay: 0.5 * cycle * (1 - green_ratio)^2 / (1 - saturation_ratio)
    # Vehicles served per phase roughly scale with green_s * 0.65 (3 lanes)
    capacity_per_cycle = max(1.0, green_s * 0.65)
    saturation = min(0.92, demand / capacity_per_cycle)
    base_delay = 0.5 * cycle_s * ((1.0 - green_ratio) ** 2) / max(0.12, 1.0 - saturation * 0.65)
    # Overflow penalty if queued demand exceeds what clears in one green phase
    overflow = max(0.0, demand - capacity_per_cycle)
    overflow_penalty = overflow * (red_s / max(capacity_per_cycle, 1.0)) * 1.4
    return float(round(base_delay + overflow_penalty, 1))


def compute_signal_comparison(ns_demand: float, ew_demand: float, ns_green: float, ew_green: float) -> dict[str, Any]:
    """Compare Mamdani Fuzzy timing against a standard fixed-time (35s/35s) controller."""
    fuzzy_cycle = ns_green + ew_green
    fixed_green = 35.0
    fixed_cycle = fixed_green * 2

    total_demand = ns_demand + ew_demand
    if total_demand <= 0:
        return {
            "fuzzy_avg_wait": 0.0,
            "fixed_avg_wait": 0.0,
            "wait_reduction_pct": 0.0,
            "fixed_phase_seconds": fixed_green,
            "fixed_cycle_seconds": fixed_cycle,
            "fuzzy_cycle_seconds": round(fuzzy_cycle, 1),
        }

    fuzzy_wait = (
        ns_demand * _estimate_axis_delay(ns_demand, ns_green, fuzzy_cycle)
        + ew_demand * _estimate_axis_delay(ew_demand, ew_green, fuzzy_cycle)
    ) / total_demand
    fixed_wait = (
        ns_demand * _estimate_axis_delay(ns_demand, fixed_green, fixed_cycle)
        + ew_demand * _estimate_axis_delay(ew_demand, fixed_green, fixed_cycle)
    ) / total_demand

    reduction = ((fixed_wait - fuzzy_wait) / fixed_wait * 100.0) if fixed_wait > 0 else 0.0
    return {
        "fuzzy_avg_wait": round(fuzzy_wait, 1),
        "fixed_avg_wait": round(fixed_wait, 1),
        "wait_reduction_pct": round(reduction, 1),
        "fixed_phase_seconds": fixed_green,
        "fixed_cycle_seconds": fixed_cycle,
        "fuzzy_cycle_seconds": round(fuzzy_cycle, 1),
    }


def evaluate_intersection(vehicles: dict[str, dict[str, int]]) -> dict:
    """Evaluate vehicle demand in two exclusive phases; turning counts select routes."""
    totals = {approach: vehicles[approach]["total"] for approach in APPROACHES}
    ns_vehicles = (totals["north"] + totals["south"]) / 2
    ew_vehicles = (totals["east"] + totals["west"]) / 2
    ns_result = evaluate(ns_vehicles, ew_vehicles)
    ew_result = evaluate(ew_vehicles, ns_vehicles)

    phases = [
        {
            "id": "north_south",
            "label": "Xe Bắc ↔ Nam",
            "seconds": ns_result["green_seconds"],
            "active_approaches": ["north", "south"],
            "movement": "vehicles",
            "rules": ns_result["fired_rules"],
        },
        {
            "id": "east_west",
            "label": "Xe Đông ↔ Tây",
            "seconds": ew_result["green_seconds"],
            "active_approaches": ["east", "west"],
            "movement": "vehicles",
            "rules": ew_result["fired_rules"],
        },
    ]

    comparison = compute_signal_comparison(
        ns_vehicles,
        ew_vehicles,
        ns_result["green_seconds"],
        ew_result["green_seconds"],
    )

    return {
        "inputs": {"vehicles": vehicles},
        "vehicle_demand": {
            "north_south": round(ns_vehicles, 1),
            "east_west": round(ew_vehicles, 1),
        },
        "active_memberships": {
            "north_south": ns_result["active_memberships"]["current"],
            "east_west": ew_result["active_memberships"]["current"],
        },
        "phases": phases,
        "cycle_seconds": round(sum(phase["seconds"] for phase in phases), 1),
        "comparison": comparison,
        "label": "Gợi ý mô phỏng 2 pha",
    }


def membership_figure() -> go.Figure:
    from plotly.subplots import make_subplots

    fig = make_subplots(
        rows=2,
        cols=1,
        vertical_spacing=0.2,
        subplot_titles=(
            "Hàm thuộc nhu cầu xe theo trục (0–50 xe trung bình)",
            "Hàm thuộc thời lượng đèn xanh (10–120 giây)",
        ),
    )
    colors = {"Thưa": "#2563eb", "Vừa": "#0891b2", "Đông": "#ea580c"}
    for term in ("Thưa", "Vừa", "Đông"):
        fig.add_trace(go.Scatter(
            x=current.universe,
            y=np.asarray(current[term].mf),
            name=term,
            line={"color": colors[term]},
        ), row=1, col=1)
    for term in ("Rất ngắn", "Ngắn", "Trung bình", "Dài", "Rất dài"):
        fig.add_trace(go.Scatter(
            x=green.universe,
            y=np.asarray(green[term].mf),
            name=term,
            line={"width": 2},
        ), row=2, col=1)
    fig.update_layout(
        template="plotly_white",
        height=540,
        margin={"l": 50, "r": 20, "t": 65, "b": 40},
        title="Các hàm thuộc của hệ thống Mamdani",
        legend={"orientation": "h", "y": -0.08},
    )
    fig.update_xaxes(title_text="Số xe trung bình / trục", range=[INPUT_MIN, INPUT_MAX], row=1, col=1)
    fig.update_xaxes(title_text="Thời lượng đèn xanh (giây)", range=[OUTPUT_MIN, OUTPUT_MAX], row=2, col=1)
    fig.update_yaxes(title_text="Độ thuộc", range=[0, 1.05], row=1, col=1)
    fig.update_yaxes(title_text="Độ thuộc", range=[0, 1.05], row=2, col=1)
    return fig


def mamdani_output(current_value: float, crossing_value: float) -> float:
    """Mamdani aggregation and centroid defuzzification for the control surface."""
    ac = memberships(current, current_value)
    ax = memberships(crossing, crossing_value)
    aggregate = np.zeros_like(green.universe)
    for rule in RULES:
        strength = min(ac[rule.current], ax[rule.crossing])
        clipped = np.fmin(strength, np.asarray(green[rule.green].mf))
        aggregate = np.fmax(aggregate, clipped)
    return float(fuzz.defuzz(green.universe, aggregate, "centroid")) if np.any(aggregate) else OUTPUT_MIN


def surface_figure() -> go.Figure:
    grid = np.linspace(INPUT_MIN, INPUT_MAX, 26)
    z = np.array([[mamdani_output(c, x) for c in grid] for x in grid])
    fig = go.Figure(go.Surface(
        x=grid,
        y=grid,
        z=z,
        colorscale="Blues",
        colorbar={"title": "Giây"},
        contours={"z": {"show": True, "usecolormap": True, "project": {"z": True}}},
    ))
    fig.update_layout(
        template="plotly_white",
        height=560,
        title="Mặt điều khiển Mamdani — nhu cầu hai trục",
        margin={"l": 0, "r": 0, "t": 45, "b": 0},
        scene={
            "xaxis_title": "Nhu cầu trục Bắc–Nam (xe trung bình)",
            "yaxis_title": "Nhu cầu trục Đông–Tây (xe trung bình)",
            "zaxis_title": "Thời gian xanh (giây)",
            "zaxis": {"range": [OUTPUT_MIN, OUTPUT_MAX]},
        },
    )
    return fig
