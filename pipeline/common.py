"""Shared plumbing for the crawlers: polite HTTP, robots.txt, JSON files and units.

Only the Python standard library is used here, and no paid keys. Two optional sources need pipeline/requirements.txt.
"""
import datetime as dt
import json
import os
import pathlib
import re
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
CURATED = ROOT / "data" / "curated"
WEB_DATA = ROOT / "web" / "public" / "data"

# Say who we are. A site that does not want us can block this name, and we will not disguise it.
REPO = os.environ.get("GITHUB_REPOSITORY")
UA = f"Mozilla/5.0 (compatible; PakkaPata/1.0{'; +https://github.com/' + REPO if REPO else ''})"

# Map area: Taxila to Rawat, Margalla Hills to Chakri Road.
BBOX = (33.35, 72.72, 33.86, 73.42)  # south, west, north, east

SQFT = {"marla": 225.0, "kanal": 4500.0, "sq. ft.": 1.0, "sqft": 1.0, "square_feet": 1.0, "sq. yd.": 9.0,
        "sqyd": 9.0, "square_yards": 9.0, "sq. m.": 10.7639, "square_meters": 10.7639, "acre": 43560.0}


class SourceError(Exception):
    """A source could not be read properly. The caller keeps yesterday's data."""


def now():
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def to_sqft(size, unit):
    try:
        size = float(size)
    except (TypeError, ValueError):
        return None
    factor = SQFT.get((unit or "").strip().lower())
    return round(size * factor, 1) if factor and size > 0 else None


def in_bbox(lat, lng):
    s, w, n, e = BBOX
    return bool(lat and lng) and s <= lat <= n and w <= lng <= e


def read_json(path, default=None):
    path = pathlib.Path(path)
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def write_json(path, data, indent=None):
    """Write through a temporary file so a crash can never leave half a file behind."""
    path = pathlib.Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    sep = (",", ":") if indent is None else (",", ": ")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=indent, separators=sep) + "\n", encoding="utf-8")
    tmp.replace(path)


def next_data(page):
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', page or "", re.S)
    return json.loads(m.group(1)) if m else None


# ---------- robots.txt ----------
def robots_rules(text):
    """Allow and disallow patterns that apply to every crawler ("User-agent: *")."""
    rules, agents, in_rules = [], [], False
    for line in text.splitlines():
        line = line.split("#", 1)[0].strip()
        if ":" not in line:
            continue
        field, value = (x.strip() for x in line.split(":", 1))
        field = field.lower()
        if field == "user-agent":
            if in_rules:
                agents, in_rules = [], False
            agents.append(value)
        elif field in ("allow", "disallow"):
            in_rules = True
            if "*" in agents and value:
                rules.append((field == "allow", value))
    return rules


def robots_allows(rules, path):
    """Longest matching rule wins, and Allow wins a tie, as RFC 9309 says."""
    best = (-1, True)
    for allow, pattern in rules:
        end = pattern.endswith("$")
        rx = ".*".join(re.escape(p) for p in pattern.rstrip("$").split("*")) + ("$" if end else "")
        if re.match(rx, path):
            best = max(best, (len(pattern), allow))
    return best[1]


class Client:
    """One request at a time, with a pause between requests and a check of robots.txt for each site."""

    def __init__(self, delay=1.0, opener=None, sleep=time.sleep):
        self.delay, self.sleep = delay, sleep
        self.open = opener or (lambda req, timeout: urllib.request.urlopen(req, timeout=timeout))
        self.rules = {}
        self.requests = 0

    def _raw(self, url, data=None, timeout=45, binary=False):
        req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Accept-Language": "en"})
        with self.open(req, timeout) as r:
            body = r.read()
            return body if binary else body.decode("utf-8", "replace")

    def allowed(self, url):
        u = urllib.parse.urlsplit(url)
        host = f"{u.scheme}://{u.netloc}"
        if host not in self.rules:
            try:
                self.rules[host] = robots_rules(self._raw(host + "/robots.txt", timeout=20))
            except urllib.error.HTTPError as e:
                if e.code >= 500 or e.code in (401, 403, 429):
                    raise SourceError(f"{host} refused robots.txt ({e.code})") from e
                self.rules[host] = []  # no robots.txt: nothing is off limits
            except OSError as e:
                raise SourceError(f"{host} is not reachable: {e}") from e
        return robots_allows(self.rules[host], u.path + (f"?{u.query}" if u.query else ""))

    def get(self, url, data=None, tries=3, timeout=45, check_robots=True, binary=False):
        """Page text, or None when the page is gone. Raises SourceError when the site refuses or stays down."""
        if check_robots and not self.allowed(url):
            raise SourceError(f"robots.txt does not allow {url}")
        last = None
        for attempt in range(tries):
            if self.requests:
                self.sleep(self.delay)
            self.requests += 1
            try:
                return self._raw(url, data, timeout, binary)
            except urllib.error.HTTPError as e:
                if e.code in (404, 410):
                    return None
                if e.code in (401, 403):  # a refusal is an answer: do not push
                    raise SourceError(f"{url} refused ({e.code})") from e
                last = e
            except OSError as e:
                last = e
            self.sleep(4 * (attempt + 1))
        raise SourceError(f"{url} failed {tries} times: {last}")
