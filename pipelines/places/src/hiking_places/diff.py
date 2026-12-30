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
    # One more for a country whose rows are also in a partial index of their own (Country.own_index).
    rows_written_per_change: int = ROWS_WRITTEN_PER_CHANGE

    @property
    def changes(self) -> int:
        return len(self.deletes) + len(self.updates) + len(self.inserts)

    @property
    def estimated_rows_written(self) -> int:
        return self.changes * self.rows_written_per_change + ROWS_WRITTEN_PER_RUN_RECORD


def diff_places(
    fresh: list[Place], live_rows: Mapping[str, Mapping], rows_written_per_change: int = ROWS_WRITTEN_PER_CHANGE
) -> PlacesDiff:
    """Compare the run with the live rows (PLACE_DATA_COLUMNS, by id). Each list is in id order."""
    fresh_by_id = {place.id: place for place in fresh}
    inserts, updates = [], []
    for place_id in sorted(fresh_by_id):
        place = fresh_by_id[place_id]
        live_row = live_rows.get(place_id)
        if live_row is None:
            inserts.append(place)
        elif _with_parsed_attributes(stored_values(place)) != _with_parsed_attributes(live_row):
            updates.append(place)
    deletes = sorted(place_id for place_id in live_rows if place_id not in fresh_by_id)
    return PlacesDiff(deletes, updates, inserts, rows_written_per_change)


def within_budget(diff: PlacesDiff, max_rows_written: int) -> PlacesDiff:
    """The first changes, in a fixed order (deletes, then updates, then inserts, each by id), that fit the budget.

    The next run recomputes the diff, so whatever is left out here is picked up then without keeping a queue.
    """
    allowed = max(0, (max_rows_written - ROWS_WRITTEN_PER_RUN_RECORD) // diff.rows_written_per_change)
    deletes = diff.deletes[:allowed]
    updates = diff.updates[: allowed - len(deletes)]
    inserts = diff.inserts[: allowed - len(deletes) - len(updates)]
    return PlacesDiff(deletes, updates, inserts, diff.rows_written_per_change)


def _with_parsed_attributes(values: Mapping) -> dict:
    """Attributes are compared as objects, so the same tags stored in another key order don't count as a change."""
    return values | {"attributes": json.loads(values["attributes"])}
