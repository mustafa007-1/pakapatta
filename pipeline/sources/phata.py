"""Punjab Housing and Town Planning Agency: the schemes it names for the Rawalpindi region.

The page gives names only, no status, so these entries say exactly that and nothing more."""
import html
import re

from ..common import SourceError

PAGE = "https://phata.punjab.gov.pk/rawalpindi-region-schemes"
# The region also covers Attock, Jhelum, Gujrat and others, which this map does not.
OURS = re.compile(r"\b(?:Rawalpindi|Taxila|Gujar Khan|Kahuta|Kallar Syedan|Murree|Kotli Sattian)$", re.I)


def parse(page):
    out = []
    for x in re.findall(r"<li\b[^>]*>([^<]+)</li>", page or ""):
        name = " ".join(html.unescape(x).split())
        if OURS.search(name) and name not in out:
            out.append(name)
    return [{"name": n} for n in out]


def fetch(client, log=print):
    rows = parse(client.get(PAGE))
    if not rows:
        raise SourceError("PHATA's page shows no scheme for Rawalpindi")
    log(f"  phata: {len(rows)} schemes")
    return rows
