"""The committed seed (fixtures/seed/routes/): its rows and the R2 objects they point to."""

import json

from hiking_routes.route_rows import RouteRow
from hiking_routes.seed import DEFAULT_SEED_DIR

SEED_ROWS = [RouteRow(**row) for row in json.loads((DEFAULT_SEED_DIR / "routes.json").read_text())]


def seed_object(key: str) -> bytes:
    return (DEFAULT_SEED_DIR / "r2" / key).read_bytes()


def seed_objects() -> dict[str, bytes]:
    return {key: seed_object(key) for row in SEED_ROWS for key in (row.geometry_key, row.profile_key)}
