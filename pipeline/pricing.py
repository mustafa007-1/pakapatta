"""Prices from live listings: remove repeats and typing mistakes, then take medians."""
import statistics
from collections import defaultdict

FAR = 6          # a price per sq ft this many times off the usual in its own area is a typing mistake or a wrongly filed home
FAR_CITY = 10    # looser when only the whole city can be compared, because areas really do differ
MIN_PEERS = 5
MIN_FOR_ESTIMATE = 3


def dedupe(listings):
    """Dealers post one home many times. The same area, deal, type, size, bedrooms and price is one home; keep the newest."""
    best = {}
    for l in sorted(listings, key=lambda x: (x["posted"], int(x["id"]))):
        best[(l["area_id"], l["purpose"], l["type"], l["sqft"], l["beds"], l["price"])] = l
    return list(best.values())


def rate(l):
    return l["price"] / l["sqft"] if l.get("sqft") and l["sqft"] >= 80 else None


def split_suspect(listings):
    """-> (usable, suspect). A listing is suspect when its price per sq ft is far from the same kind of home:
    in its own area if there are enough of them, otherwise in the whole city."""
    peers = defaultdict(list)
    for l in listings:
        r = rate(l)
        if r:
            for scope in (l["area_id"], l["city"]):
                peers[(scope, l["purpose"], l["type"])].append(r)
    mid = {k: statistics.median(v) for k, v in peers.items() if len(v) >= MIN_PEERS}
    good, bad = [], []
    for l in listings:
        r = rate(l)
        ref, far = mid.get((l["area_id"], l["purpose"], l["type"])), FAR
        if not ref:
            ref, far = mid.get((l["city"], l["purpose"], l["type"])), FAR_CITY
        # hard limits catch a rent filed as a sale and the other way round
        wrong = (l["purpose"] == "buy" and l["price"] < 1_000_000) or (l["purpose"] == "rent" and not 3_000 <= l["price"] <= 5_000_000)
        if l["type"] != "room":  # a room's size often covers the whole flat, so its rate says little
            wrong = wrong or (r and ref and not ref / far <= r <= ref * far)
        (bad if wrong else good).append(l)
    return good, bad


def stat(values):
    v = sorted(values)
    return {"mid": round(statistics.median(v)), "low": round(v[0]), "high": round(v[-1]), "n": len(v)} if v else None


def area_prices(listings):
    """{"buy": {"3": stat}, "rent": {...}, "marla": price per marla of houses for sale}"""
    out = {"buy": {}, "rent": {}}
    groups = defaultdict(list)
    for l in listings:
        if l["beds"] and l["type"] != "room":
            groups[(l["purpose"], min(l["beds"], 6))].append(l["price"])
    for (purpose, beds), v in sorted(groups.items()):
        out[purpose][str(beds)] = stat(v)
    marla = [rate(l) * 225 for l in listings if l["purpose"] == "buy" and l["type"] == "house" and rate(l)]
    if len(marla) >= MIN_FOR_ESTIMATE:
        out["marla"] = stat(marla)
    return out


def yields(places):
    """Yearly rent as a share of the price, measured where one area has both for the same bedrooms."""
    v = [p["prices"]["rent"][b]["mid"] * 12 / p["prices"]["buy"][b]["mid"] for p in places if p.get("prices")
         for b in p["prices"]["rent"] if b in p["prices"]["buy"]]
    v = [y for y in v if 0.005 < y < 0.15]
    return {"rate": round(statistics.median(v), 4), "pairs": len(v)} if len(v) >= MIN_PEERS else None


def add_estimates(place, model):
    """Fill a missing rent (or price) from the other one. Always stored apart from real medians."""
    if not model:
        return
    est = {"buy": {}, "rent": {}}
    p = place["prices"]
    for b, s in p["buy"].items():
        if b not in p["rent"] and s["n"] >= MIN_FOR_ESTIMATE:
            est["rent"][b] = round(s["mid"] * model["rate"] / 12, -3)
    for b, s in p["rent"].items():
        if b not in p["buy"] and s["n"] >= MIN_FOR_ESTIMATE:
            est["buy"][b] = round(s["mid"] * 12 / model["rate"], -5)
    p["est"] = {k: v for k, v in est.items() if v}
