import numpy as np

from fuzzy_controller import OUTPUT_MAX, OUTPUT_MIN, evaluate, membership_figure, surface_figure


def test_boundary_values_are_finite_and_bounded():
    for current, crossing in ((0, 0), (50, 50), (0, 50), (50, 0)):
        result = evaluate(current, crossing)
        assert OUTPUT_MIN <= result["green_seconds"] <= OUTPUT_MAX
        assert np.isfinite(result["green_seconds"])


def test_zero_load_has_short_recommendation():
    result = evaluate(0, 0)
    assert result["green_seconds"] < 35


def test_busy_current_and_quiet_crossing_get_very_long_rule():
    result = evaluate(50, 0)
    assert result["green_seconds"] > 90
    assert result["fired_rules"][0]["output"] == "Rất dài"


def test_quiet_current_and_busy_crossing_get_very_short_rule():
    result = evaluate(0, 50)
    assert result["green_seconds"] < 25
    assert result["fired_rules"][0]["output"] == "Rất ngắn"


def test_both_busy_does_not_get_very_long_rule():
    result = evaluate(50, 50)
    assert result["fired_rules"][0]["output"] == "Trung bình"


def test_charts_use_configured_system():
    membership = membership_figure()
    surface = surface_figure()
    assert membership.data
    assert surface.data
    assert len(surface.data[0].z) == 26
