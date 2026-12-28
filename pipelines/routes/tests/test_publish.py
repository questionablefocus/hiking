"""Loading a run with Wrangler: objects first, then the rows, then cleaning up; unchanged objects aren't re-sent.

Wrangler is replaced by an in-memory bucket and database that answer the same commands.
"""

import json
from pathlib import Path

import pytest

from hiking_routes import publish as publishing
from hiking_routes.r2_objects import R2Object, write_objects


class FakeCloudflare:
    def __init__(self):
        self.bucket: dict[str, bytes] = {}
        self.route_keys: set[str] = set()  # what the routes table points at
        self.puts: list[str] = []
        self.events: list[str] = []
        self.next_route_keys: set[str] = set()

    def wrangler(self, *arguments: str, capture: bool = False) -> str:
        if arguments[:2] == ("d1", "execute") and "--command" in arguments:
            rows = [{"geometry_key": key, "profile_key": key} for key in sorted(self.route_keys)]
            return json.dumps([{"results": rows}])
        if arguments[:2] == ("d1", "execute") and "--file" in arguments:
            self.events.append("load rows")
            self.route_keys = set(self.next_route_keys)
            return ""
        command, path = arguments[2], arguments[3].split("/", 1)[1]
        if command == "put":
            self.bucket[path] = Path(arguments[arguments.index("--file") + 1]).read_bytes()
            self.puts.append(path)
            self.events.append(f"put {path}")
            return ""
        if command == "get":
            if path not in self.bucket:
                raise RuntimeError("The specified key does not exist.")
            return self.bucket[path].decode()
        if command == "delete":
            self.bucket.pop(path)
            self.events.append(f"delete {path}")
            return ""
        raise AssertionError(arguments)


@pytest.fixture
def cloudflare(monkeypatch):
    fake = FakeCloudflare()
    monkeypatch.setattr(publishing, "_wrangler", fake.wrangler)
    return fake


def run(cloudflare: FakeCloudflare, tmp_path: Path, bodies: dict[str, bytes]) -> None:
    objects = [R2Object(key, "application/json", body) for key, body in bodies.items()]
    root = tmp_path / f"run-{len(cloudflare.events)}"
    write_objects(objects, root)
    cloudflare.next_route_keys = set(bodies)
    cloudflare.puts.clear()
    import_sql = root / "import.sql"
    import_sql.write_text("-- rows")
    publishing.publish(publishing.TARGETS["preview"], objects, root, import_sql)


def test_objects_are_uploaded_before_the_rows_are_loaded(cloudflare, tmp_path):
    run(cloudflare, tmp_path, {"routes/a/profile.json": b"a1", "routes/b/profile.json": b"b1"})

    assert cloudflare.events.index("load rows") > cloudflare.events.index("put routes/a/profile.json")
    assert cloudflare.bucket["routes/a/profile.json"] == b"a1"


def test_a_second_run_uploads_only_what_changed_and_deletes_what_dropped_out(cloudflare, tmp_path):
    run(cloudflare, tmp_path, {"routes/a/profile.json": b"a1", "routes/b/profile.json": b"b1"})

    run(cloudflare, tmp_path, {"routes/a/profile.json": b"a2", "routes/c/profile.json": b"c1"})

    assert sorted(cloudflare.puts) == ["routes/_manifest.json", "routes/a/profile.json", "routes/c/profile.json"]
    assert "routes/b/profile.json" not in cloudflare.bucket
    assert cloudflare.events[-2:] == ["delete routes/b/profile.json", "put routes/_manifest.json"]


def test_an_unchanged_run_uploads_nothing_but_the_manifest(cloudflare, tmp_path):
    bodies = {"routes/a/profile.json": b"a1", "routes/b/profile.json": b"b1"}
    run(cloudflare, tmp_path, bodies)

    run(cloudflare, tmp_path, bodies)

    assert cloudflare.puts == ["routes/_manifest.json"]
