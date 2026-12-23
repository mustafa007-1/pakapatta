"""OpenStreetMap (ODbL): named places, real society boundaries, and what is nearby."""
import json
import urllib.parse

from ..common import BBOX, SourceError

MIRRORS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
           "https://overpass.private.coffee/api/interpreter"]
BB = "({},{},{},{})".format(*BBOX)
NAMED = f'way["landuse"="residential"]["name"]{BB};relation["landuse"="residential"]["name"]{BB};way["place"]["name"]{BB};relation["place"]["name"]{BB};'
PLACES = (f'[out:json][timeout:120];(node["place"~"suburb|neighbourhood|quarter|village|town|hamlet|locality|city_block"]["name"]{BB};{NAMED});out center tags;')
SHAPES = f"[out:json][timeout:120];({NAMED});out geom;"
POIS = (f'[out:json][timeout:180];(nwr["leisure"="park"]["name"]{BB};nwr["amenity"~"^(school|college|university|hospital|bus_station)$"]{BB};'
        f'nwr["shop"~"^(mall|supermarket)$"]{BB};nwr["public_transport"="station"]{BB};nwr["railway"~"^(station|halt)$"]{BB};'
        f'nwr["highway"="bus_stop"]["name"~"etro",i]{BB};);out center tags;')


def _query(client, q):
    body, last = urllib.parse.urlencode({"data": q}).encode(), None
    for url in MIRRORS:  # the Overpass API is public and made for this
        try:
            d = json.loads(client.get(url, data=body, tries=2, timeout=240, check_robots=False))
            if d.get("elements") and not d.get("remark"):
                return d["elements"]
            last = d.get("remark") or "empty answer"
        except (SourceError, ValueError, TypeError) as e:
            last = e
    raise SourceError(f"OpenStreetMap: {last}")


def poi_kind(t):
    if t.get("leisure") == "park":
        return "park"
    if t.get("amenity") in ("school", "college", "university"):
        return "school"
    if t.get("amenity") == "hospital":
        return "hospital"
    if t.get("shop") in ("mall", "supermarket"):
        return "shopping"
    if t.get("railway") in ("station", "halt") or t.get("amenity") == "bus_station" or t.get("public_transport") == "station" or t.get("highway") == "bus_stop":
        return "transit"
    return None


def name_of(t):
    return t.get("name:en") or t.get("name")


def simplify(elements_places, elements_shapes, elements_pois):
    def r(x):
        return round(x, 5)

    def pt(e):
        c = e.get("center") or e
        return (r(c["lat"]), r(c["lon"])) if "lat" in c else (None, None)
    places, shapes, pois = [], [], []
    for e in elements_places:
        lat, lng = pt(e)
        if lat:
            places.append({"name": name_of(e["tags"]), "lat": lat, "lng": lng})
    for e in elements_shapes:
        geo = [e["geometry"]] if e.get("geometry") else [m["geometry"] for m in e.get("members") or [] if m.get("role") != "inner" and m.get("geometry")]
        for ring in join_rings([[(r(p["lon"]), r(p["lat"])) for p in g] for g in geo]):
            shapes.append({"id": f"{e['type'][0]}{e['id']}", "name": name_of(e["tags"]), "ring": ring})
    for e in elements_pois:
        lat, lng = pt(e)
        k = poi_kind(e.get("tags") or {})
        if lat and k:
            pois.append({"k": k, "name": name_of(e["tags"]), "lat": lat, "lng": lng})
    return {"places": places, "shapes": shapes, "pois": pois}


def join_rings(parts):
    """Join the ways of a boundary end to end. Pieces that never close are dropped, not forced shut."""
    parts, rings = [list(p) for p in parts if len(p) > 1], []
    while parts:
        ring = parts.pop(0)
        grew = True
        while ring[0] != ring[-1] and grew:
            grew = False
            for i, s in enumerate(parts):
                if s[0] == ring[-1]:
                    ring += s[1:]
                elif s[-1] == ring[-1]:
                    ring += s[::-1][1:]
                else:
                    continue
                parts.pop(i)
                grew = True
                break
        if ring[0] == ring[-1] and len(ring) >= 4:
            rings.append(ring)
    return rings


def fetch(client, log=print):
    out = simplify(_query(client, PLACES), _query(client, SHAPES), _query(client, POIS))
    if len(out["places"]) < 300 or len(out["pois"]) < 300:
        raise SourceError(f"OpenStreetMap answer looks too small: {len(out['places'])} places, {len(out['pois'])} amenities")
    log(f"  osm: {len(out['places'])} places, {len(out['shapes'])} boundaries, {len(out['pois'])} amenities")
    return out
