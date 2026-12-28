"""Run the spike end to end, or one step at a time: `uv run spike <step>`."""

import argparse

from . import dem_sources, download, extract, places, profiles, report, routes, seed, volumes

STEPS = {
    "download-osm": download.download_osm,
    "extract": extract.extract_all,
    "stitch": routes.stitch_pilot_routes,
    "download-dem": dem_sources.download_dems,
    "elevation": profiles.build_profiles,
    "places": places.analyse_places,
    "seed": seed.write_seed_data,
    "volumes": volumes.estimate_volumes,
    "report": report.write_report,
}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("step", choices=[*STEPS, "all"])
    step = parser.parse_args().step
    for name, run in STEPS.items():
        if step in (name, "all"):
            print(f"== {name}")
            run()
