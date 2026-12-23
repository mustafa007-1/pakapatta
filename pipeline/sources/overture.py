"""Overture Maps places: hospitals, schools and malls that OpenStreetMap does not have yet.

Overture mixes sources of very different quality, so only entries it is at least 90% sure of are used, only when the name
itself says what the place is, and only under the CDLA Permissive 2.0 licence. Contact details are dropped at once."""
import json
import pathlib
import re
import subprocess
import sys
import tempfile

from ..common import BBOX, SourceError, in_bbox

SURE = 0.9
LICENCE = "CDLA-Permissive-2.0"
RULES = {
    "hospital": ({"hospital"}, r"\bhospital\b|\bmedical (?:cent(?:er|re)|complex)\b"),
    "school": ({"elementary_school", "middle_school", "high_school", "college_university", "education", "place_of_learning"}, r"\b(?:school|university)\b"),
    "shopping": ({"shopping_mall", "department_store", "supermarket"}, r"\b(?:mall|supermarket|hypermarket|mega ?mart|cash (?:&|and) carry|imtiaz|carrefour|metro)\b"),
}
NOT = r"coaching|online|academy|tuition|consultan|driving|ultrasound|\blab\b|veterinary|\bpet|equipment|management system|alumni|old boys|society|kohat|peshawar|lahore|karachi"


def pick(feature):
    q = feature.get("properties") or {}
    name = " ".join(((q.get("names") or {}).get("primary") or "").split())
    if not 4 <= len(name) <= 80 or re.search(r"@|https?:|\d{7}", name) or re.search(NOT, name, re.I):
        return None
    if (q.get("confidence") or 0) < SURE or q.get("operating_status") in ("permanently_closed", "temporarily_closed"):
        return None
    licences = {s.get("license") for s in q.get("sources") or []}
    if licences != {LICENCE}:
        return None
    for kind, (categories, words) in RULES.items():
        if q.get("basic_category") in categories and re.search(words, name, re.I):
            lng, lat = feature["geometry"]["coordinates"][:2]
            return {"k": kind, "name": name, "lat": round(lat, 5), "lng": round(lng, 5)} if in_bbox(lat, lng) else None
    return None


def parse(features):
    seen, out = set(), []
    for p in filter(None, map(pick, features)):
        same = (p["k"], p["name"].lower(), round(p["lat"], 3), round(p["lng"], 3))
        if same not in seen:
            seen.add(same)
            out.append(p)
    return sorted(out, key=lambda p: (p["k"], p["name"], p["lat"]))


def fetch(client=None, log=print):
    s, w, n, e = BBOX
    with tempfile.TemporaryDirectory() as d:
        f = pathlib.Path(d) / "places.geojson"
        try:
            subprocess.run([sys.executable, "-m", "overturemaps", "download", f"--bbox={w},{s},{e},{n}", "-f", "geojson", "--type=place", "-o", str(f)],
                           check=True, timeout=900, capture_output=True, text=True)
            features = json.loads(f.read_text(encoding="utf-8"))["features"]
        except (OSError, subprocess.SubprocessError, ValueError, KeyError) as x:
            why = (getattr(x, "stderr", None) or str(x)).strip().splitlines()
            raise SourceError(f"Overture: {why[-1] if why else 'no answer'}") from x
    out = parse(features)
    log(f"  overture: {len(out)} of {len(features)} places kept")
    return out
