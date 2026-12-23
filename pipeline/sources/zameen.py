"""Zameen.com new projects: developer prices per unit.

robots.txt keeps crawlers out of Zameen's Islamabad and Rawalpindi listing pages, so those are never read.
The /new-projects/ pages are open and embed their data as JSON.
"""
import datetime as dt
import re

from ..common import SourceError, next_data, to_sqft

BASE = "https://www.zameen.com/new-projects/"
CITIES = {"Islamabad": "islamabad-3-1", "Rawalpindi": "rawalpindi-41-1"}
TYPE = {"flats": "flat", "penthouse": "flat", "houses": "house", "farm houses": "house", "plots": "plot"}
RECHECK_DAYS = 14


def _query(page, name):
    d = next_data(page)
    q = ((((d or {}).get("props") or {}).get("pageProps") or {}).get("initialState") or {}).get("contentApi", {}).get("queries") or {}
    return next((v["data"] for k, v in q.items() if k.startswith(name) and isinstance(v, dict) and v.get("data")), None)


def _f(v):
    try:
        return float(v or 0) or None
    except (TypeError, ValueError):
        return None


def project_url(slug):
    return BASE + re.sub(r"-(\d+)-\1$", r"-\1", slug).lower() + "/"


def parse_list(page):
    d = _query(page, "getListingData")
    if not d:
        return None, 0
    rows = [{"id": p["id"], "name": " ".join((p.get("title") or "").split()), "area": p.get("location_name"), "city": p.get("city_name"),
             "url": project_url(p["slug"]), "types": [t.get("type_title") for t in p.get("property_types") or []],
             "image": ((p.get("image_list") or [{}])[0] or {}).get("url")} for p in d.get("projects") or []]
    return rows, int((d.get("page_info") or {}).get("total_pages") or 0)


def beds_of(offer):
    for f in offer.get("offering_features") or []:
        if (f.get("offering_features") or f.get("title") or "").lower().startswith("bedroom"):
            try:
                return int(f.get("value"))
            except (TypeError, ValueError):
                break
    m = re.search(r"(\d+)\s*bed", offer.get("title") or "", re.I)
    return int(m.group(1)) if m else None


def parse_project(page):
    d = _query(page, "getProjectDetail")
    if not d:
        return None
    ov, loc, hl = d.get("overview") or {}, d.get("location_data") or {}, d.get("highlights") or {}
    units = []
    for pt in d.get("property_types") or []:
        kind = TYPE.get(((pt.get("property_type") or {}).get("type_title") or pt.get("name") or "").strip().lower())
        for o in (pt.get("offering") or []) if kind else []:
            units.append(unit(kind, o.get("title"), o.get("min_area"), o.get("max_area"), o.get("area_unit"),
                              o.get("min_price"), o.get("max_price"), beds_of(o)))
    return {"lat": _f(ov.get("latitude") or loc.get("latitude")), "lng": _f(ov.get("longitude") or loc.get("longitude")),
            "approval": hl.get("authority_approval") or None, "possession": hl.get("possession") or None,
            "updated": (ov.get("updatedAt") or "")[:10] or None, "units": units}


def unit(kind, title, lo, hi, u, pmin, pmax, beds):
    return {"type": kind, "title": " ".join((title or "").split()), "beds": beds if kind != "plot" and beds else None,
            "sqft": to_sqft(lo, u), "sqft_max": to_sqft(hi, u), "size": _f(lo), "unit": (u or "").lower(),
            "price_min": _f(pmin), "price_max": _f(pmax)}


def fetch(client, known, log=print, today=None):
    """Read the lists every day; read a project page again only when it is new or two weeks old."""
    today = today or dt.date.today()
    rows = {}
    for city, slug in CITIES.items():
        page, pages = 1, 1
        while page <= pages:
            got, total = parse_list(client.get(f"{BASE}{slug}/?page={page}"))
            if got is None:
                raise SourceError(f"Zameen {city} page {page} shows no project data")
            pages = total or pages
            rows.update((r["id"], r) for r in got)
            page += 1
    old, out, read = {p["id"]: p for p in known}, [], 0
    for r in rows.values():
        if not any((t or "").lower() in TYPE for t in r["types"]):
            continue  # shops and offices only
        prev = old.get(r["id"])
        if prev and prev.get("read") and (today - dt.date.fromisoformat(prev["read"])).days < RECHECK_DAYS:
            out.append({**prev, **r})
            continue
        detail = parse_project(client.get(r["url"]))
        read += 1
        if detail:
            out.append({**r, **detail, "read": today.isoformat()})
        elif prev:
            out.append({**prev, **r})
    log(f"  zameen: {len(out)} residential projects, {read} pages read")
    return sorted(out, key=lambda p: p["id"])
