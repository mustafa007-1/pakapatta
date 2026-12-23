"""Decide when two names mean the same society.

Calling the wrong society illegal would hurt real people, so matching is strict: two names match only when they are
the same after removing filler words. "Taj Residencia" and "Taj Residencia (Lotus Block)" are different names.
Anything looser is only ever offered as "similar names", never as a verdict.
"""
import re

FILLER = {"housing", "scheme", "schemes", "society", "scoiety", "project", "cooperative", "coopertaive", "opertaive", "co", "operative", "cooperate", "coop",
          "the", "of", "in", "ltd", "limited", "pvt", "private", "chs", "ehs", "islamabad", "rawalpindi", "and", "e", "revised", "rev"}
ROMAN = {"i": "1", "ii": "2", "iii": "3", "iv": "4", "v": "5", "vi": "6", "vii": "7", "viii": "8", "ix": "9", "x": "10"}
SAME = {"gardens": "garden", "greens": "green", "towns": "town", "villas": "villa", "vilas": "villa", "ph": "phase", "phases": "phase",
        "residentia": "residencia", "residenica": "residencia", "residency": "residencia", "ghauri": "ghouri", "topcity": "top city", "empolyees": "employees",
        "blk": "block", "sec": "sector", "extention": "extension", "ext": "extension", "defence": "dha", "defense": "dha"}
# words that carry no identity on their own, so they cannot make two names "similar"
COMMON = {"phase", "block", "sector", "town", "city", "garden", "villa", "valley", "enclave", "residencia", "road", "extension", "green", "farm",
          "farms", "view", "hills", "hill", "colony", "homes", "avenue", "employees", "new", "park", "heights", "zone", "land", "sub", "division",
          "dha", "airport", "defense", "defence", "old", "main", "east", "west", "north", "south", "house", "houses", "sectors", "blocks", "all"}


def tokens(name):
    n = (name or "").lower().replace("&", " and ").replace("’", "").replace("'", "")
    n = re.sub(r"\bm/s\b", " ", n)
    n = re.sub(r"\b([a-i])\s*-\s*(\d{1,2})\s*/\s*(\d)\b", r"\1\2sub\3", n)   # G-11/2 is a different place from G-11
    n = re.sub(r"\b([a-i])\s*-\s*(\d{1,2})\b", r"\1\2", n)
    out = []
    for t in re.findall(r"[a-z]+\d+(?:sub\d)?|[a-z]+|\d+", n):
        if not (out and out[-1] in ("block", "sector")):  # "Sector I" is a letter, "Phase I" is a number
            t = ROMAN.get(t, t)
        out += SAME.get(t, t).split()
    return out


def key(name):
    toks = [t for t in tokens(name) if t not in FILLER]
    return " ".join(toks) or " ".join(tokens(name))


def official_key(name, road_words=True):
    """CDA writes the road after a comma ("Abdullah Garden, Kurri Road"). Drop that part, keep phases and blocks."""
    head, *rest = re.split(r",", name)
    keep = [p for p in rest if re.search(r"\b(phase|block|sector|ph)\b", p, re.I) and not re.search(r"\broad\b", p, re.I)]
    # drop a trailing road, but only when a name is left over
    if road_words:
        head = re.sub(r"\s+(?:Karor/Lehtrar|Simly Dam|Lehtrar|Murree|Kurri|Kuri|Karor|Park|Korang)\s+Road\b.*$", "", head, flags=re.I) or head
    return key(" ".join([head, *keep]))


def distinctive(name):
    return {t for t in tokens(name) if t not in FILLER and t not in COMMON and not t.isdigit() and len(t) > 2}


SECTOR = re.compile(r"^(?:sector\s+)?([a-i])\s*-\s*(\d{1,2})(?:\s*/\s*(\d))?(?:\s+markaz)?$", re.I)


def sector_of(name):
    """'G-11/2' -> 'G-11'. None when the name is not a plain Islamabad sector."""
    m = SECTOR.match((name or "").strip())
    return f"{m.group(1).upper()}-{int(m.group(2))}" if m else None


PROJECT = r"(?:town|city|valley|enclave|villas?|homes|gardens?|avenue|residen\w*|farms?|meadows|hills?|colony|greens?|block|houses?|scheme|heights|estate)"
HONORIFIC = re.compile(rf"\b(?:mr|mrs|miss|raja|haji|syed|sheikh|ch|chaudhry|chaudhary|malik)\b\.?,?\s+(?!{PROJECT}\b)", re.I)
LAND = re.compile(r"\(?\b(?:land[\s-]*)?sub\s*-?\s*div(?:i)?sion\b\)?(?:\s+of\b)?", re.I)


def is_private_person(name):
    """RDA's illegal list also names individuals who divided up their own land. Those are people, not societies to look
    up, so they are counted but never stored or published."""
    if HONORIFIC.search(name + " "):
        return True
    m = LAND.search(name)
    if not m:
        return False
    # "Land Sub Division <who>" or "<which> (Land Sub Division)": whatever names it must sound like a project
    label = name[m.end():] if re.search(r"[A-Za-z]{2}", name[m.end():]) else name[:m.start()]
    return not re.search(rf"\b{PROJECT}\b", label, re.I)
