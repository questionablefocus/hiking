"""Deterministic URL slugs for every row of a run.

Configured routes keep the slug from the config. Every other route is named after its OSM name, and a stage or
variant after its own name, prefixed with its route's slug when the name doesn't already start with it.

Slugs are given out in tiers: first the configured routes' families (the pilot), then everything discovered.
Within a tier, a slug wanted by more than one row gets the relation ID appended on every row that wants it, so
the result never depends on row order. A slug taken in an earlier tier is never given up, so adding routes
can't change a pilot slug; the later row gets the relation ID instead. (Appending a county instead would need
admin boundaries, which the job doesn't read.)
"""

import re
import unicodedata
from collections import Counter
from dataclasses import dataclass

CONFIGURED_TIER = 0
DISCOVERED_TIER = 1


@dataclass(frozen=True)
class SlugRequest:
    relation_id: int
    name: str
    tier: int
    parent_id: int | None = None  # the route a stage or variant belongs to
    configured_slug: str | None = None


# Dashes and hyphens outside ASCII, from the hyphen (U+2010) to the horizontal bar (U+2015), and the minus sign:
# they separate words as a hyphen does, rather than being dropped with the other non-ASCII (an en dash between
# A and B gives "a-b", not "ab").
UNICODE_DASHES = re.compile("[\u2010-\u2015\u2212]")


def slugify(text: str) -> str:
    ascii_text = unicodedata.normalize("NFKD", UNICODE_DASHES.sub("-", text)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")


def assign_slugs(requests: list[SlugRequest]) -> dict[int, str]:
    slugs = _configured_slugs(requests)
    taken = set(slugs.values())
    for tier in sorted({request.tier for request in requests}):
        for is_child in (False, True):  # routes first, so their stages and variants can take their slug as prefix
            group = [
                request
                for request in requests
                if request.tier == tier
                and (request.parent_id is not None) == is_child
                and request.relation_id not in slugs
            ]
            wanted = {request.relation_id: _wanted_slug(request, slugs) for request in group}
            clashes = {slug for slug, count in Counter(wanted.values()).items() if count > 1} | taken
            for relation_id, slug in wanted.items():
                slugs[relation_id] = f"{slug}-{relation_id}" if slug in clashes else slug
            taken |= {slugs[relation_id] for relation_id in wanted}
    return slugs


def _configured_slugs(requests: list[SlugRequest]) -> dict[int, str]:
    fixed = {request.relation_id: request.configured_slug for request in requests if request.configured_slug}
    repeated = sorted(slug for slug, count in Counter(fixed.values()).items() if count > 1)
    if repeated:
        raise ValueError(f"The config gives more than one route the slug {', '.join(repeated)}")
    return fixed


def _wanted_slug(request: SlugRequest, slugs: dict[int, str]) -> str:
    slug = slugify(request.name)
    parent_slug = slugs.get(request.parent_id) if request.parent_id is not None else None
    if parent_slug and not (slug == parent_slug or slug.startswith(f"{parent_slug}-")):
        slug = f"{parent_slug}-{slug}" if slug else parent_slug
    return slug or f"route-{request.relation_id}"
