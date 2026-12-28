"""Behaviour of the climb totals: noise in the height data shouldn't count as climbing."""

import numpy as np
import pytest

from hiking_spike.elevation import RECOMMENDED_SMOOTHING, SmoothingMethod, fill_missing_heights, resample_line


def test_a_steady_climb_with_one_metre_wobbles_counts_only_the_real_climb():
    steady = np.linspace(100, 200, 401)
    wobbly = steady + np.where(np.arange(401) % 2, 1.0, -1.0)

    raw = SmoothingMethod("raw").totals(wobbly)
    recommended = RECOMMENDED_SMOOTHING.totals(wobbly)

    assert raw.ascent_m > 400
    assert recommended.ascent_m == pytest.approx(100, abs=RECOMMENDED_SMOOTHING.threshold_m + 2)
    assert recommended.max_m == pytest.approx(201, abs=1)


def test_a_hill_counts_its_climb_and_its_descent():
    hill = np.concatenate([np.linspace(50, 150, 50), np.linspace(150, 80, 50)])

    totals = RECOMMENDED_SMOOTHING.totals(hill)

    assert totals.ascent_m == pytest.approx(100, abs=3)
    assert totals.descent_m == pytest.approx(70, abs=3)


def test_holes_in_the_height_data_are_filled_from_either_side():
    heights, filled = fill_missing_heights(np.array([10.0, np.nan, np.nan, 40.0]))

    assert filled == 2
    assert heights.tolist() == [10.0, 20.0, 30.0, 40.0]


def test_lines_are_sampled_every_25_m_and_always_include_the_end():
    resampled = resample_line([(0, 0), (0, 110)])

    assert resampled.distances_m.tolist() == [0, 25, 50, 75, 100, 110]
