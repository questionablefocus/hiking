"""Small HTTP fetches (published checksums, whether a file exists) with curl, retried with backoff.

Python's urllib connects to a host's addresses one at a time, and on GitHub's runners the first, IPv6, can fail
with "Network is unreachable" before IPv4 is tried, while curl in the same job connects. So small fetches use curl,
like the big downloads, and each is tried ATTEMPTS times.
"""

import subprocess
import time
from collections.abc import Callable

ATTEMPTS = 3
FIRST_BACKOFF_S = 5  # then 10 s
TIMEOUT_S = 60


class RetryableFetchError(RuntimeError):
    """A fetch that failed in a way worth trying again, e.g. a server error."""


def curl_text(url: str) -> str:
    """The body of url. A connection failure or an HTTP error status raises CalledProcessError."""
    command = ["curl", "--fail", "--silent", "--show-error", "--location", "--max-time", str(TIMEOUT_S), url]
    return subprocess.run(command, capture_output=True, text=True, check=True).stdout


def curl_status(url: str) -> int:
    """The HTTP status of a HEAD request for url. A connection failure raises CalledProcessError."""
    command = ["curl", "--silent", "--show-error", "--head", "--location", "--max-time", str(TIMEOUT_S)]
    command += ["--output", "/dev/null", "--write-out", "%{http_code}", url]
    return int(subprocess.run(command, capture_output=True, text=True, check=True).stdout)


def with_retries[T](fetch: Callable[[], T], what: str, sleep: Callable[[float], None] | None = None) -> T:
    """fetch(), tried up to ATTEMPTS times when it fails to connect or reach the server, waiting longer each time
    (with sleep, time.sleep by default)."""
    for attempt in range(1, ATTEMPTS + 1):
        try:
            return fetch()
        except (subprocess.CalledProcessError, RetryableFetchError, OSError) as error:
            if attempt == ATTEMPTS:
                raise
            detail = (error.stderr or "").strip() if isinstance(error, subprocess.CalledProcessError) else error
            print(f"  retrying {what} ({detail})")
            (sleep or time.sleep)(FIRST_BACKOFF_S * 2 ** (attempt - 1))
    raise AssertionError("unreachable")
