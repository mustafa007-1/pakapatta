"""Pakistan Bureau of Statistics: how fast house rent rises across urban Pakistan, from its Monthly Review.

There is no figure for a single city, so the site shows it only as background."""
import io
import re
import urllib.parse
import zipfile

from ..common import SourceError

PAGE = "https://www.pbs.gov.pk/price-statistics/"
MONTHS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")


def reviews(page):
    """[(month as 2026-11, link)], newest first."""
    out = {}
    for month, year, link in re.findall(r'month:\s*"([A-Za-z]+)\.?\s+(\d{4})"\s*,\s*review:\s*"([^"]+)"', page or ""):
        if month[:3].lower() in MONTHS:
            out[f"{year}-{MONTHS.index(month[:3].lower()) + 1:02d}"] = urllib.parse.urljoin("https://www.pbs.gov.pk/", link)
    return sorted(out.items(), reverse=True)


def parse_rent(text):
    """The first "House rent" row is the urban one: weight, index this month, last month, a year ago, change on month, change on year."""
    n = r"([\d.]+)"
    m = re.search(rf"House\s+rent\s+{n}\s+{n}\s+{n}\s+{n}\s+([+-])\s*{n}\s+([+-])\s*{n}", text or "", re.I)
    if not m:
        raise SourceError("PBS: no house rent row in the Monthly Review")
    weight, index, last, year_ago = (float(m.group(i)) for i in range(1, 5))
    change = float(m.group(7) + m.group(8))
    # the printed change has to follow from the printed indices, or the row was misread
    if not 15 < weight < 25 or abs((index / year_ago - 1) * 100 - change) > 0.06:
        raise SourceError(f"PBS: the house rent row does not add up: {m.group(0)}")
    return {"index": index, "year_ago": year_ago, "change": change}


def text_of(data, link):
    if link.lower().endswith(".docx"):
        xml = zipfile.ZipFile(io.BytesIO(data)).read("word/document.xml").decode("utf-8")
        return " ".join(re.sub(r"<[^>]+>", " ", xml).split())
    try:
        import pypdf
    except ImportError as e:
        raise SourceError("PBS: reading the PDF needs pypdf (pip install -r pipeline/requirements.txt)") from e
    return "\n".join(p.extract_text() or "" for p in pypdf.PdfReader(io.BytesIO(data)).pages)


def fetch(client, old=None, log=print):
    found = reviews(client.get(PAGE))
    if not found:
        raise SourceError("PBS: no Monthly Review on the page")
    month, link = found[0]
    if old and old["month"] >= month:
        log(f"  pbs: still {old['month']}")
        return old
    data = client.get(link, binary=True, timeout=120)
    if not data:
        raise SourceError(f"PBS: {link} is gone")
    out = {"month": month, **parse_rent(text_of(data, link)), "url": link}
    log(f"  pbs: urban house rent {out['change']:+}% in the year to {month}")
    return out
