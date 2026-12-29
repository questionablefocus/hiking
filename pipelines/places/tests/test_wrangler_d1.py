"""Reading Wrangler's output: the rows a remote write reports, and the rows a query returns."""

import subprocess
from pathlib import Path

import pytest

from hiking_places.countries import COUNTRIES
from hiking_places.country_extract import extract_url
from hiking_places.d1 import WranglerD1

# What `wrangler d1 execute --remote --file … --json` (Wrangler 4.177) prints when stdout isn't a terminal, as in CI:
# its upload progress, coloured because GitHub Actions supports colour, then the JSON. Reconstructed from Wrangler's
# source (executeRemotely and its non-interactive spinner), since capturing it means a remote write.
REMOTE_FILE_IMPORT_STDOUT = (Path(__file__).parent / "fixtures" / "wrangler_remote_file_import_stdout.txt").read_text(
    encoding="utf-8"
)
LOCAL_FILE_STDOUT = (
    '[\n  {\n    "results": [],\n    "success": true,\n    "meta": {\n      "duration": 0\n    }\n  }\n]\n'
)


@pytest.fixture
def wrangler_prints(monkeypatch):
    def stub(stdout: str) -> None:
        def run(command, **options):
            return subprocess.CompletedProcess(command, returncode=0, stdout=stdout, stderr="")

        monkeypatch.setattr(subprocess, "run", run)

    return stub


def test_a_remote_write_reports_the_rows_written_after_wranglers_progress_lines(wrangler_prints, tmp_path):
    wrangler_prints(REMOTE_FILE_IMPORT_STDOUT)

    assert WranglerD1("hiking-places-gb", remote=True).execute_file(tmp_path / "changes-001.sql") == 634


def test_a_local_write_has_no_rows_written_to_report(wrangler_prints, tmp_path, capsys):
    wrangler_prints(LOCAL_FILE_STDOUT)

    assert WranglerD1("PLACES_GB_DB", remote=False).execute_file(tmp_path / "changes-001.sql") is None
    assert capsys.readouterr().out == ""


def test_unreadable_output_after_a_write_is_shown_rather_than_failing_the_run(wrangler_prints, tmp_path, capsys):
    wrangler_prints("Something unexpected\n")

    assert WranglerD1("hiking-places-gb", remote=True).execute_file(tmp_path / "changes-001.sql") is None
    assert "Something unexpected" in capsys.readouterr().out


def test_a_query_returns_its_rows(wrangler_prints):
    wrangler_prints('[\n  {\n    "results": [{"id": "osm:node:1", "category": "pub"}],\n    "success": true\n  }\n]\n')

    assert WranglerD1("hiking-places-gb", remote=True).query("SELECT id, category FROM places") == [
        {"id": "osm:node:1", "category": "pub"}
    ]


def test_the_uk_extract_is_downloaded_from_its_region_folder():
    assert extract_url(COUNTRIES["gb"]) == (
        "https://download.geofabrik.de/europe/united-kingdom/united-kingdom-latest.osm.pbf"
    )
