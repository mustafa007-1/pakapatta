"""Rawalpindi Development Authority: approved and illegal housing schemes, from the feed behind rda.gop.pk."""
import html
import json

from ..common import SourceError
from ..names import is_private_person

API = "https://rda.gop.pk/backend/api/societies/{}?page={}"


def parse(text):
    d = json.loads(text)
    rows = []
    for s in d.get("societies") or []:
        def clean(k):
            return " ".join(html.unescape(s.get(k) or "").split())
        if clean("name"):
            rows.append({"name": clean("name"), "location": clean("location"), "note": clean("statusDescription"),
                         "updated": (s.get("updatedAt") or "")[:10], "map": (s.get("map") or {}).get("mapUrl")})
    return rows, int(d.get("totalSocieties") or 0), int(d.get("totalPages") or 0)


def fetch(client, log=print):
    out = {}
    for kind in ("approved", "illegal"):
        rows, page, pages, total = [], 1, 1, 0
        while page <= pages:
            got, total, pages = parse(client.get(API.format(kind, page)))
            rows += got
            page += 1
        if not rows or len(rows) < total * 0.95:
            raise SourceError(f"RDA {kind}: read {len(rows)} of {total}")
        out[kind] = [r for r in rows if not is_private_person(r["name"])]
        out["private"] = out.get("private", 0) + len(rows) - len(out[kind])
        log(f"  rda {kind}: {len(rows)}")
    return out
