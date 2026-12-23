"""Join the snapshots in data/raw into the files the website reads.

  python -m pipeline.build
"""
import csv
import datetime as dt
import re
from collections import defaultdict

from . import geo, legal, names, pricing
from .common import CURATED, RAW, ROOT, WEB_DATA, in_bbox, now, read_json, write_json
from .sources.phata import PAGE as PHATA_PAGE

NEAR_KINDS = ("park", "transit", "school", "hospital", "shopping")
NEAR_MAX = 3000
MAX_AGE_DAYS = 365  # an ad older than this is a home that is almost surely gone
AUTH_CITY = {"CDA": "Islamabad", "RDA": "Rawalpindi", "PHATA": "Rawalpindi"}
SAME_SPOT = 150  # metres: an Overture place this close to an OpenStreetMap one of its kind is the same place
HISTORY = ROOT / "data" / "history.csv"


# ---------- official records ----------
def official_records(cda, rda, phata=()):
    """Every scheme on every list, as one flat table."""
    out = []

    def add(authority, name, verdict, words, **extra):
        out.append({"id": f"{authority.lower()}{len(out)}", "by": authority, "name": name, "key": names.official_key(name),
                    "verdict": verdict, "words": words, **{k: v for k, v in extra.items() if v}})
    for s in cda["schemes"]:
        where = ", ".join(x for x in (f"Zone {s['zone']}" if s["zone"] else None, s["road"]) if x)
        add("CDA", s["name"], legal.cda_verdict(s["lop"], s["noc"]), legal.cda_words(s), where=where, kanal=s["kanal"], url=s["url"])
    for s in cda["illegal"]:
        add("CDA", s["name"], "illegal", "On CDA's list of illegal housing schemes.", where=f"Zone {s['zone']}", url="https://cda.gov.pk/illegal-housing-schemes")
    for s in rda["approved"]:
        add("RDA", s["name"], legal.rda_verdict(s["note"]), legal.rda_words(s["note"]), where=s["location"], url="https://rda.gop.pk/ahs",
            updated=s["updated"], map=s["map"], part=legal.partial_warning(s["note"]))
    for s in rda["illegal"]:
        add("RDA", s["name"], "illegal", "On RDA's list of illegal housing schemes." + (f" {legal.rda_words(s['note'])}" if s["note"] else ""),
            where=s["location"], url="https://rda.gop.pk/ihs", updated=s["updated"])
    for s in phata:
        add("PHATA", s["name"], "gov", "Named on PHATA's page of schemes in the Rawalpindi region. The page gives no approval status.", url=PHATA_PAGE)
    # Two different sites can share a name ("National Police Foundation" is approved in E-11 and illegal in O-9).
    # When an illegal entry names its sector and the same name is also approved, the sector becomes part of the name.
    approved = {r["key"] for r in out if r["verdict"] != "illegal"}
    for r in out:
        sector = re.search(r",\s*([A-Z]-\d{1,2})\s*$", r["name"])
        if r["verdict"] == "illegal" and sector and r["key"] in approved:
            r["base"], r["key"] = r["key"], r["key"] + " " + names.key(sector.group(1))
    return out


def verdict_for(records, city):
    """One verdict from the records that carry exactly this name."""
    if not records:
        return None
    kinds = {r["verdict"] for r in records}
    if "illegal" in kinds and kinds & {"noc", "plan"}:
        return "mixed"
    own = [r for r in records if AUTH_CITY[r["by"]] == city] or records
    return max((r["verdict"] for r in own), key=legal.ORDER.index)


class Matcher:
    def __init__(self, records, aliases, notices):
        self.by_key, self.by_name, self.records = defaultdict(list), {}, records
        for r in records:
            self.by_key[r["key"]].append(r)
            self.by_name[(r["by"], r["name"])] = r
        self.alias = {}
        for k, refs in aliases.items():
            if not k.startswith("_"):
                self.alias[names.key(k)] = [self.by_name[tuple(x)] for x in refs if tuple(x) in self.by_name]
        self.notices = defaultdict(list)
        for n in notices:
            for k in {names.key(m) for m in n["match"]}:  # two spellings of one name must not repeat the notice
                self.notices[k].append({f: n[f] for f in ("by", "date", "text", "url")})
        self.words = {r["id"]: names.distinctive(r["name"]) for r in records}

    def exact(self, name, city):
        """Records that carry exactly this name. An alias in data/curated decides first; an empty alias means "never match"."""
        k = names.key(name)
        if k in self.alias:
            return self.alias[k]
        hits = [r for r in self.by_key.get(k, []) if r["verdict"] != "illegal" or AUTH_CITY[r["by"]] == city]
        # approved under this name, and one sector of the same name is on an illegal list: show both
        if any(r["verdict"] in ("noc", "plan") for r in hits):
            hits = hits + [r for r in self.records if r.get("base") == k]
        return hits

    def similar(self, name, exclude=(), limit=5):
        """Entries that share every distinctive word of the name, closest first. A hint to check, never a verdict."""
        want = names.distinctive(name)
        if not want or names.sector_of(name) or re.search(r"\broad$", name.strip(), re.I):
            return []
        skip, mine = {r["id"] for r in exclude}, set(names.tokens(name))
        out = [r for r in self.records if r["id"] not in skip and want <= self.words[r["id"]]]

        def distance(r):
            theirs = set(names.tokens(r["name"])) - names.FILLER
            return -len(mine & theirs), len(theirs - mine), r["name"]
        return sorted(out, key=distance)[:limit]


# ---------- places ----------
class Locator:
    """Coordinates by exact name, from the listings site first and OpenStreetMap second."""

    def __init__(self, areas, osm):
        self.areas, self.osm = defaultdict(list), defaultdict(list)
        for a in areas.values():
            if a.get("name") and in_bbox(a["lat"], a["lng"]):
                self.areas[names.key(a["name"])].append((a["lat"], a["lng"]))
        for p in osm["places"]:
            if p["name"] and in_bbox(p["lat"], p["lng"]):
                self.osm[names.key(p["name"])].append((p["lat"], p["lng"]))

    def find(self, k):
        for table, label in ((self.areas, "Graana area guide"), (self.osm, "OpenStreetMap place with the same name")):
            pts = table.get(k) or []
            # one name in two far-apart spots cannot be placed honestly
            if pts and all(geo.metres(pts[0], q) < 2500 for q in pts):
                return pts[0], label
        return None, None


def area_point(aid, areas):
    a = areas.get(str(aid)) or {}
    if in_bbox(a.get("lat"), a.get("lng")):
        return (a["lat"], a["lng"]), False
    parent = areas.get(str(a.get("parent"))) or {}
    if in_bbox(parent.get("lat"), parent.get("lng")):
        return (parent["lat"], parent["lng"]), True
    return None, False


def merge_pois(osm, extra):
    """OpenStreetMap first. Overture only fills gaps."""
    have = defaultdict(list)
    for p in osm:
        have[p["k"]].append((p["lat"], p["lng"]))
    return osm + [p for p in extra if all(geo.metres((p["lat"], p["lng"]), q) > SAME_SPOT for q in have[p["k"]])]


class Nearby:
    CELL = 0.03

    def __init__(self, pois):
        self.grid = defaultdict(list)
        for p in pois:
            self.grid[self._cell(p["lat"], p["lng"])].append(p)

    def _cell(self, lat, lng):
        return int(lat / self.CELL), int(lng / self.CELL)

    def around(self, lat, lng):
        cy, cx = self._cell(lat, lng)
        best = {}
        for dy in (-1, 0, 1):
            for dx in (-2, -1, 0, 1, 2):
                for p in self.grid.get((cy + dy, cx + dx), []):
                    d = geo.metres((lat, lng), (p["lat"], p["lng"]))
                    if d <= NEAR_MAX and d < best.get(p["k"], (NEAR_MAX + 1,))[0]:
                        best[p["k"]] = (d, p["name"])
        return {k: [int(round(best[k][0], -1)), best[k][1]] for k in NEAR_KINDS if k in best}


def attach_shapes(places, shapes):
    """Real outlines from OpenStreetMap, only when the name is the same and the outline is where the place is."""
    by_key = defaultdict(list)
    for s in shapes:
        if s["name"] and 0.01 <= geo.area_km2(s["ring"]) <= 45:
            by_key[names.key(s["name"])].append(s)
    feats, used = [], set()
    for p in places:
        if p["kind"] == "project" or p.get("approx"):
            continue
        for s in by_key.get(names.key(p["name"]), []):
            near = geo.inside(p["lat"], p["lng"], s["ring"]) or min(geo.metres((p["lat"], p["lng"]), (y, x)) for x, y in s["ring"]) < 1500
            if near and s["id"] not in used:
                used.add(s["id"])
                p["shape"] = 1
                feats.append({"type": "Feature", "properties": {"pid": p["id"]},
                              "geometry": {"type": "Polygon", "coordinates": [[list(c) for c in geo.thin(s["ring"])]]}})
    return feats


def build(raw, curated, history=(), stamp=None):
    listings, areas, projects = raw["listings"], raw["areas"], raw["projects"]
    records = official_records(raw["cda"], raw["rda"], raw.get("phata") or ())
    match = Matcher(records, curated["aliases"], curated["notices"])
    locate, nearby = Locator(areas, raw["osm"]), Nearby(merge_pois(raw["osm"]["pois"], raw.get("overture") or []))
    status = raw.get("status") or {}
    read = dt.date.fromisoformat(((status.get("graana") or {}).get("at") or now())[:10])
    cutoff = (read - dt.timedelta(days=MAX_AGE_DAYS)).isoformat()
    recent = [l for l in listings if l["posted"] >= cutoff]
    unique = pricing.dedupe(recent)
    good, suspect = pricing.split_suspect(unique)
    by_area = defaultdict(list)
    for l in good:
        by_area[l["area_id"]].append(l)

    places, homes, unplaced, claimed = [], [], 0, set()
    for aid, ls in sorted(by_area.items()):
        name = (ls[0]["area"] or (areas.get(str(aid)) or {}).get("name") or "").strip()
        point, approx = area_point(aid, areas)
        label = "Graana area guide" if point and not approx else "the area it belongs to" if point else None
        if not point:
            point, label = locate.find(names.key(name))
        if not name or not point:
            unplaced += len(ls)
            continue
        city = max(("Islamabad", "Rawalpindi"), key=lambda c: sum(l["city"] == c for l in ls))
        recs = match.exact(name, city)
        claimed |= {r["id"] for r in recs}
        p = {"id": f"a{aid}", "kind": "area", "name": name, "city": city, "lat": round(point[0], 5), "lng": round(point[1], 5), "by": label,
             "verdict": verdict_for(recs, city) or ("sector" if names.sector_of(name) else "none"), "records": [r["id"] for r in recs],
             "similar": [r["id"] for r in match.similar(name, recs)], "notices": match.notices.get(names.key(name), []),
             "sale": sum(l["purpose"] == "buy" for l in ls), "rent": sum(l["purpose"] == "rent" for l in ls), "prices": pricing.area_prices(ls)}
        if approx:
            p["approx"] = 1
        places.append(p)
        homes += [[p["id"], l["id"], l["purpose"][0], l["type"], l["beds"], l["baths"], l["price"], l["sqft"], l["size"], l["unit"], l["posted"], l["slug"]] for l in ls]
    model = pricing.yields(places)
    for p in places:
        pricing.add_estimates(p, model)
    add_trends(places, history)

    # schemes on an official list that nobody is listing homes in right now, when their name can be placed
    groups = defaultdict(list)
    for r in records:
        if r["id"] not in claimed:
            groups[(r["key"], AUTH_CITY[r["by"]])].append(r)
    for (k, city), recs in groups.items():
        point, label = locate.find(k)
        # a wrong pin on an illegal or cancelled scheme would blame an innocent place, so those need a person's check first
        if point and verdict_for(recs, city) in ("illegal", "revoked", "mixed") and recs[0]["name"] not in curated["placed"]:
            continue
        if point:
            places.append({"id": f"s{recs[0]['id']}", "kind": "scheme", "name": recs[0]["name"], "city": city, "lat": round(point[0], 5), "lng": round(point[1], 5),
                           "by": label, "verdict": verdict_for(recs, city), "records": [r["id"] for r in recs], "similar": [],
                           "notices": match.notices.get(names.key(recs[0]["name"]), []), "sale": 0, "rent": 0})

    for z in projects:
        units = [u for u in z.get("units") or [] if not re.search(r"\brent", u["title"], re.I)]  # some projects list rentals among the units for sale
        if not in_bbox(z.get("lat"), z.get("lng")) or not units:
            continue
        priced = [u for u in units if u["price_min"]]
        places.append({"id": f"p{z['id']}", "kind": "project", "name": z["name"], "city": z["city"], "area": z["area"], "lat": round(z["lat"], 5), "lng": round(z["lng"], 5),
                       "by": "Zameen project page", "verdict": "none", "records": [], "similar": [r["id"] for r in match.by_key.get(names.key(z["name"]), [])][:5], "notices": [], "sale": 0, "rent": 0,
                       "url": z["url"], "image": z.get("image"), "approval": z.get("approval"), "possession": z.get("possession"), "updated": z.get("updated"),
                       "from": min((u["price_min"] for u in priced), default=None),
                       "units": [[u["type"], u["title"], u["beds"], u["sqft"], u["sqft_max"], u["price_min"], u["price_max"]] for u in units[:24]]})
    for p in places:
        p["near"] = nearby.around(p["lat"], p["lng"])
    shapes = attach_shapes(places, raw["osm"]["shapes"])
    on_map = {rid for p in places for rid in p["records"]}
    for r in records:
        r["place"] = next((p["id"] for p in places if r["id"] in p["records"]), None) if r["id"] in on_map else None
        n = match.notices.get(names.key(r["name"]))
        if n:
            r["notices"] = n
    count = defaultdict(int)
    for r in records:
        count[f"{r['by']}-{r['verdict']}"] += 1
    app = {"built": stamp or now(), "sources": status, "yield": model, "rent": raw.get("rent_index"),
           "counts": {"homes": len(homes), "sale": sum(h[2] == "b" for h in homes), "rent": sum(h[2] == "r" for h in homes),
                      "listed": len(listings), "old": len(listings) - len(recent), "repeats": len(recent) - len(unique), "suspect": len(suspect), "unplaced": unplaced,
                      "areas": sum(p["kind"] == "area" for p in places), "projects": sum(p["kind"] == "project" for p in places),
                      "records": len(records), "private": raw["rda"].get("private", 0), "verdicts": dict(sorted(count.items()))},
           "places": places}
    return {"app": app, "homes": homes, "records": [{k: v for k, v in r.items() if k not in ("key", "base") and v is not None} for r in records],
            "shapes": {"type": "FeatureCollection", "features": shapes}}


# ---------- price history ----------
def history_rows(places, day):
    return [[day, p["id"], (p["prices"].get("marla") or {}).get("mid") or "", p["sale"], p["rent"]] for p in places if p["kind"] == "area"]


def add_trends(places, history):
    """Price per marla over time. Appears by itself once there are two weeks of daily records."""
    by = defaultdict(list)
    for day, pid, marla, *_ in history:
        if marla:
            by[pid].append([day, int(marla)])
    for p in places:
        pts = sorted(by.get(p["id"], []))
        if len(pts) >= 3 and (dt.date.fromisoformat(pts[-1][0]) - dt.date.fromisoformat(pts[0][0])).days >= 14:
            step = max(1, len(pts) // 60)
            p["trend"] = pts[::-step][::-1]


def read_history():
    if not HISTORY.exists():
        return []
    with HISTORY.open(encoding="utf-8", newline="") as f:
        return list(csv.reader(f))[1:]


def write_history(rows, places, day):
    """Keep one row per area per day it changed, so the file stays small."""
    rows = [r for r in rows if r[0] != day]
    last = {r[1]: r[2:] for r in sorted(rows)}
    rows += [r for r in history_rows(places, day) if [str(x) for x in r[2:]] != last.get(r[1])]
    HISTORY.parent.mkdir(parents=True, exist_ok=True)
    with HISTORY.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["date", "place", "price_per_marla", "for_sale", "for_rent"])
        w.writerows(sorted(rows, key=lambda r: (r[0], r[1])))


def write_csv(out):
    rec = {r["id"]: r for r in out["records"]}
    with (WEB_DATA / "societies.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["name", "city", "kind", "verdict", "official_wording", "homes_for_sale", "homes_to_rent", "median_price_per_marla", "lat", "lng"])
        for p in out["app"]["places"]:
            w.writerow([p["name"], p["city"], p["kind"], p["verdict"], " | ".join(f"{rec[i]['by']}: {rec[i]['words']}" for i in p["records"]),
                        p["sale"], p["rent"], ((p.get("prices") or {}).get("marla") or {}).get("mid"), p["lat"], p["lng"]])
    with (WEB_DATA / "official-list.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["authority", "name", "verdict", "official_wording", "location", "source"])
        for r in out["records"]:
            w.writerow([r["by"], r["name"], r["verdict"], r["words"], r.get("where"), r["url"]])


def load():
    raw = {"listings": read_json(RAW / "listings.json"), "areas": read_json(RAW / "areas.json"), "projects": read_json(RAW / "projects.json", []),
           "cda": read_json(RAW / "cda.json"), "rda": read_json(RAW / "rda.json"), "osm": read_json(RAW / "osm.json"), "status": read_json(RAW / "status.json", {}),
           # optional: the site works without them
           "phata": read_json(RAW / "phata.json", []), "overture": read_json(RAW / "overture.json", []), "rent_index": read_json(RAW / "rent_index.json")}
    missing = [k for k in ("listings", "areas", "cda", "rda", "osm") if not raw[k]]
    if missing:
        raise SystemExit(f"Missing snapshots in data/raw: {', '.join(missing)}. Run: python -m pipeline.refresh")
    return raw


def load_curated():
    checked = read_json(CURATED / "checked.json")
    return {"aliases": read_json(CURATED / "aliases.json"), "notices": read_json(CURATED / "notices.json")["notices"], "placed": checked["placed"]}


def main():
    raw = load()
    curated = load_curated()
    history = read_history()
    out = build(raw, curated, history)
    day = ((raw["status"].get("graana") or {}).get("at") or now())[:10]
    write_history(history, out["app"]["places"], day)
    for name, key in (("app.json", "app"), ("homes.json", "homes"), ("records.json", "records"), ("shapes.json", "shapes")):
        write_json(WEB_DATA / name, out[key])
    write_csv(out)
    c = out["app"]["counts"]
    print(f"built: {c['homes']} homes in {c['areas']} areas, {c['projects']} projects, {c['records']} official records, {len(out['shapes']['features'])} outlines")
    print(f"left out: {c['old']} old ads, {c['repeats']} repeats, {c['suspect']} suspect prices, {c['unplaced']} homes with no location, {c['private']} private people")


if __name__ == "__main__":
    main()
