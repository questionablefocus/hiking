"""Where places sit relative to a route: distance off it and distance along it from the start."""

import pytest

from hiking_spike.corridor import RouteCorridor

LAT = 51.0
METRES_PER_0_001_LON = 70.0  # roughly, at 51 degrees north


def test_distance_along_is_measured_from_the_start_and_skips_the_gap_between_pieces():
    first_piece = [(0.000, LAT), (0.010, LAT)]  # about 700 m
    second_piece = [(0.020, LAT), (0.030, LAT)]  # starts after a 700 m gap
    corridor = RouteCorridor([first_piece, second_piece])

    indexes, off_route, along = corridor.locate([0.005, 0.025], [LAT, LAT], max_distance_m=100)

    assert list(indexes) == [0, 1]
    assert off_route == pytest.approx([0, 0], abs=1)
    assert along[0] == pytest.approx(5 * METRES_PER_0_001_LON, rel=0.02)
    assert along[1] == pytest.approx(15 * METRES_PER_0_001_LON, rel=0.02)  # 700 m of first piece + 350 m


def test_places_further_than_the_search_radius_are_left_out():
    corridor = RouteCorridor([[(0.000, LAT), (0.010, LAT)]])

    indexes, off_route, _ = corridor.locate([0.005, 0.005], [LAT + 0.001, LAT + 0.05], max_distance_m=500)

    assert list(indexes) == [0]
    assert off_route[0] == pytest.approx(111, abs=2)
