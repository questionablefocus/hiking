"""What a run changes: the freshly built places compared with the rows already live in D1."""

import json
from collections.abc import Mapping
from dataclasses import dataclass

from .place import Place
from .sql import stored_values

# What D1 is estimated to count as rows written for each change, since index entries count as well as the row:
# the row itself, the primary key index on id, and places_category_lat_lon. Inserts, updates and deletes all count
# the same, which overstates an update that leaves category, lat and lon alone.
PLACES_INDEXES = 2
ROWS_WRITTEN_PER_CHANGE = 1 + PLACES_INDEXES
# The import_runs row and its (dataset, finished_at) index entry.
ROWS_WRITTEN_PER_RUN_RECORD = 2


@dataclass(frozen=True)
class PlacesDiff:
    deletes: list[str]  # IDs live in D1 that this run didn't see
    updates: list[Place]  # places whose stored columns differ, ignoring imported_at
    inserts: list[Place]  # places new to D1

    @property
    def changes(self) -> int:
        return len(self.deletes) + len(self.updates) + len(self.inserts)

    @property
    def estimated_rows_written(self) -> int:
        return self.changes * ROWS_WRITTEN_PER_CHANGE + ROWS_WRITTEN_PER_RUN_RECORD


def diff_places(fresh: list[Place], live_rows: Mapping[str, Mapping]) -> PlacesDiff:
    """Compare the run with the live rows (by id, without imported_at). Each list is in id order."""
    fresh_by_id = {place.id: place for place in fresh}
    inserts, updates = [], []
    for place_id in sorted(fresh_by_id):
        place = fresh_by_id[place_id]
        live_row = live_rows.get(place_id)
        if live_row is None:
            inserts.append(place)
        elif _comparable_place(place) != _comparable_row(live_row):
            updates.append(place)
    deletes = sorted(place_id for place_id in live_rows if place_id not in fresh_by_id)
    return PlacesDiff(deletes=deletes, updates=updates, inserts=inserts)


def within_budget(diff: PlacesDiff, max_rows_written: int) -> PlacesDiff:
    """The first changes, in a fixed order (deletes, then updates, then inserts, each by id), that fit the budget.

    The next run recomputes the diff, so whatever is left out here is picked up then without keeping a queue.
    """
    allowed = max(0, (max_rows_written - ROWS_WRITTEN_PER_RUN_RECORD) // ROWS_WRITTEN_PER_CHANGE)
    deletes = diff.deletes[:allowed]
    updates = diff.updates[: allowed - len(deletes)]
    inserts = diff.inserts[: allowed - len(deletes) - len(updates)]
    return PlacesDiff(deletes=deletes, updates=updates, inserts=inserts)


def _comparable_place(place: Place) -> dict:
    values = stored_values(place, imported_at="")
    del values["imported_at"]
    return _with_parsed_attributes(values)


def _comparable_row(row: Mapping) -> dict:
    return _with_parsed_attributes({column: value for column, value in row.items() if column != "imported_at"})


def _with_parsed_attributes(values: dict) -> dict:
    """Attributes are compared as objects, so the same tags stored in another key order don't count as a change."""
    return values | {"attributes": json.loads(values["attributes"])}
