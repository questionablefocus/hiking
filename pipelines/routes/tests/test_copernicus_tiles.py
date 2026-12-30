"""Which Copernicus tiles a run downloads: those its lines pass through, not every tile in their bounding boxes."""

from hiking_routes.dem import copernicus_tiles_along


def tile(lat: int, lon: int) -> str:
    lat_part = f"{'N' if lat >= 0 else 'S'}{abs(lat):02d}_00"
    lon_part = f"{'E' if lon >= 0 else 'W'}{abs(lon):03d}_00"
    return f"Copernicus_DSM_COG_10_{lat_part}_{lon_part}_DEM"


def test_a_long_l_shaped_trail_needs_only_the_tiles_it_passes_through():
    # North for three degrees, then east for three: its bounding box holds 16 tiles, the line enters 7.
    north_then_east = [(-120.5, 32.5), (-120.5, 33.5), (-120.5, 35.5), (-119.5, 35.5), (-117.5, 35.5)]

    tiles = copernicus_tiles_along([north_then_east])

    assert tiles == {
        tile(32, -121),
        tile(33, -121),
        tile(34, -121),
        tile(35, -121),
        tile(35, -120),
        tile(35, -119),
        tile(35, -118),
    }


def test_tiles_of_every_line_are_gathered_once():
    stage = [(-0.5, 51.2), (-0.4, 51.3)]
    variant_in_the_next_tile = [(0.2, 51.4), (0.3, 51.5)]

    tiles = copernicus_tiles_along([stage, stage, variant_in_the_next_tile])

    assert tiles == {tile(51, -1), tile(51, 0)}


def test_a_line_just_inside_a_tile_edge_also_gets_the_neighbouring_tile_its_heights_are_interpolated_from():
    hugging_the_51st_parallel = [(-0.5, 51.0002), (-0.3, 51.0002)]

    tiles = copernicus_tiles_along([hugging_the_51st_parallel])

    assert tiles == {tile(51, -1), tile(50, -1)}
