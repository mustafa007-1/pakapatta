"""Capital Development Authority, Islamabad: the status of private schemes, and the list of illegal ones."""
import html
import re

from ..common import SourceError

SCHEMES = "https://cda.gov.pk/housing-schemes?letter=all"
ILLEGAL = "https://cda.gov.pk/illegal-housing-schemes"


def _text(s):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", s or "")).split()).strip()


def parse_schemes(page):
    """One row per scheme. Each scheme is read only up to the next heading, so a scheme with a missing
    badge can never pick up its neighbour's status."""
    out = []
    for block in re.split(r"<h5\b", page or "")[1:]:
        link = re.search(r'<a[^>]+href="([^"]*/housing-schemes/[^"/?]+)"[^>]*>(.*?)</a>', block, re.S)
        if not link:
            continue
        t = _text("<x " + block)

        def field(rx):
            m = re.search(rx, t)
            return m.group(1).strip() if m else None
        # a badge ends where the next badge or any other text element starts
        badge = {k.upper(): _text(v) for k, v in re.findall(r"<span[^>]*badge[^>]*>\s*(LOP|NOC):\s*(.*?)</span>", block, re.S)}
        area = field(r"Area:\s*([\d.,]+)")
        out.append({"name": _text(link.group(2)), "url": html.unescape(link.group(1)), "zone": field(r"Zone:\s*Zone\s*(\d)"),
                    "road": field(r"Road:\s*(.*?)\s*\|"), "kanal": float(area.replace(",", "")) if area else None,
                    "lop": badge.get("LOP"), "noc": badge.get("NOC")})
    return out


def parse_illegal(page):
    out = []
    for zone, block in re.findall(r'<section[^>]+id="zone-(\d)"[^>]*>(.*?)</section>', page or "", re.S):
        out += [{"name": n, "zone": zone} for n in (_text(x) for x in re.findall(r"<li\b[^>]*>(.*?)</li>", block, re.S)) if n]
    return out


def fetch(client, log=print):
    schemes, illegal = parse_schemes(client.get(SCHEMES)), parse_illegal(client.get(ILLEGAL))
    if len(schemes) < 20 or len(illegal) < 20:
        raise SourceError(f"CDA lists look wrong: {len(schemes)} schemes, {len(illegal)} illegal")
    log(f"  cda: {len(schemes)} schemes, {len(illegal)} illegal")
    return {"schemes": schemes, "illegal": illegal}
