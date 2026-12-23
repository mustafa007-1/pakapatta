"""Graana.com: homes for sale and to rent, and the coordinates of each area.

Each search page embeds its 30 listings as JSON. Only facts about the home are kept. The names and phone
numbers of the people who posted a listing are never read into our records.
"""
import re

from ..common import SourceError, next_data, to_sqft

BASE = "https://www.graana.com"
CITY = {1: "Islamabad", 3: "Rawalpindi"}
SEARCHES = [("buy", 1, "/sale/residential-properties-sale-islamabad-1/"),
            ("rent", 1, "/rent/residential-properties-rent-islamabad-1/"),
            ("buy", 3, "/sale/residential-properties-sale-rawalpindi-3/"),
            ("rent", 3, "/rent/residential-properties-rent-rawalpindi-3/")]
TYPE = {"house": "house", "farmhouse": "house", "flat": "flat", "penthouse": "flat", "upperportion": "portion",
        "lowerportion": "portion", "annexe": "portion", "basement": "portion", "room": "room"}
PER_PAGE = 30


def _num(v):
    try:
        f = float(v)
        return f if f > 0 else None
    except (TypeError, ValueError):
        return None


def _int(v):
    n = _num(v)
    return int(n) if n else None


def parse_search(page):
    """-> (listings, total on the site), or (None, None) when the page holds no listing data."""
    d = next_data(page)
    pp = ((d or {}).get("props") or {}).get("pageProps") or {}
    if "properties" not in pp:
        return None, None
    slugs = {m.group(2): m.group(1) for m in re.finditer(r"/property/([a-z0-9-]+-(\d+))/", page)}
    out = []
    for p in pp["properties"] or []:
        area, city = p.get("area") or {}, CITY.get((p.get("city") or {}).get("id") or p.get("cityId"))
        price, aid = _num(p.get("price")), area.get("id") or p.get("areaId")
        if not (city and price and aid):
            continue
        pid = str(p["id"])
        out.append({"id": pid, "purpose": "rent" if p.get("purpose") == "rent" else "buy",
                    "type": TYPE.get((p.get("subtype") or "").lower(), "other"), "area_id": int(aid),
                    "area": " ".join((area.get("name") or "").split()), "city": city, "price": round(price),
                    "size": _num(p.get("size")), "unit": (p.get("sizeUnit") or "").lower(),
                    "sqft": to_sqft(p.get("size"), p.get("sizeUnit")), "beds": _int(p.get("bed")),
                    "baths": _int(p.get("bath")), "posted": (p.get("createdAt") or "")[:10], "slug": slugs.get(pid)})
    return out, int(pp.get("propertiesCount") or 0)


def parse_area(page):
    d = next_data(page)
    g = (((d or {}).get("props") or {}).get("pageProps") or {}).get("areaGuide")
    if not g:
        return None
    return {"name": " ".join((g.get("name") or "").split()), "lat": _num(g.get("lat")), "lng": _num(g.get("lon")),
            "city": g.get("city_name"), "parent": _int(g.get("parent_id"))}


def fetch_listings(client, log=print):
    found = {}
    for purpose, _, path in SEARCHES:
        page, total, bad = 1, None, 0
        while True:
            text = client.get(BASE + path + (f"?page={page}" if page > 1 else ""))
            rows, n = parse_search(text)
            if rows is None:
                bad += 1
                if bad >= 3:
                    raise SourceError(f"Graana {path} shows no listing data (the page changed, or it is a security check)")
            else:
                total = total or n
                found.update((r["id"], r) for r in rows)
            if (total is not None and page * PER_PAGE >= total) or page >= 300:
                break
            page += 1
        log(f"  graana {purpose} {path.split('-')[-2]}: {total} on the site, {len(found)} collected in all")
    return sorted(found.values(), key=lambda r: int(r["id"]))


def fetch_areas(client, ids, known, log=print):
    """Coordinates never move, so only areas we have not seen (or could not place) are read."""
    areas = dict(known)
    todo = [i for i in sorted(ids) if str(i) not in areas]
    while todo:
        i = todo.pop(0)
        a = parse_area(client.get(f"{BASE}/area/{i}/x/"))
        areas[str(i)] = a or {"name": None, "lat": None, "lng": None, "city": None, "parent": None}
        parent = a and not a["lat"] and a["parent"]
        if parent and str(parent) not in areas and parent not in todo:
            todo.append(parent)
    log(f"  graana areas: {len(areas)}")
    return areas
