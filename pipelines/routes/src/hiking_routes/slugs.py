"""Deterministic URL slugs for every row of a run.

Routes keep the slug from the config. A stage or variant gets its name as a slug, prefixed with its route's slug
when the name doesn't already start with it. Any slug that would be shared (with a configured route or with
another stage or variant) gets the relation ID appended, on every row that wants it, so the result depends only
on the rows in the run and never on their order.
"""

import re
import unicodedata
from collections import Counter
from dataclasses import dataclass


@dataclass(frozen=True)
class SlugRequest:
    relation_id: int
    name: str
    parent_slug: str | None  # None for a configured route, whose slug is fixed
    configured_slug: str | None = None


def slugify(text: str) -> str:
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")


def assign_slugs(requests: list[SlugRequest]) -> dict[int, str]:
    fixed = {request.relation_id: request.configured_slug for request in requests if request.configured_slug}
    repeated = sorted(slug for slug, count in Counter(fixed.values()).items() if count > 1)
    if repeated:
        raise ValueError(f"The config gives more than one route the slug {', '.join(repeated)}")
    wanted = {
        request.relation_id: _wanted_slug(request.name, request.parent_slug)
        for request in requests
        if not request.configured_slug
    }
    duplicates = {slug for slug, count in Counter(wanted.values()).items() if count > 1} | set(fixed.values())
    generated = {
        relation_id: f"{slug}-{relation_id}" if slug in duplicates else slug for relation_id, slug in wanted.items()
    }
    return fixed | generated


def _wanted_slug(name: str, parent_slug: str | None) -> str:
    slug = slugify(name)
    if parent_slug and not (slug == parent_slug or slug.startswith(f"{parent_slug}-")):
        slug = f"{parent_slug}-{slug}" if slug else parent_slug
    return slug
