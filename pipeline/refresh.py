"""Read every source again, then rebuild the site data. This is what the daily job runs.

  python -m pipeline.refresh              everything that is due
  python -m pipeline.refresh graana cda   only these

If a source is down, refuses, or suddenly returns far less than yesterday, its last good snapshot stays in place and
the site shows how old it is. One broken source never takes the others, or the site, down with it.
"""
import datetime as dt
import sys
import traceback

from . import build
from .common import RAW, Client, SourceError, now, read_json, write_json
from .sources import cda, graana, osm, overture, pbs, phata, rda, zameen

KEEP_AT_LEAST = 0.6  # of the previous size
EVERY = {"osm": 7, "phata": 7, "pbs": 7, "overture": 28}  # days between reads; everything else is daily


def guard(label, new, old):
    if old and new < old * KEEP_AT_LEAST:
        raise SourceError(f"{label}: {new} found, {old} last time. Keeping the last good copy.")


def do_graana(client):
    old = read_json(RAW / "listings.json", [])
    rows = graana.fetch_listings(client)
    guard("listings", len(rows), len(old))
    if not rows:
        raise SourceError("Graana returned no listings")
    areas = graana.fetch_areas(client, {r["area_id"] for r in rows}, read_json(RAW / "areas.json", {}))
    write_json(RAW / "areas.json", areas, indent=0)
    write_json(RAW / "listings.json", rows, indent=0)
    return len(rows)


def do_cda(client):
    d, old = cda.fetch(client), read_json(RAW / "cda.json") or {"schemes": [], "illegal": []}
    for k in ("schemes", "illegal"):
        guard(f"CDA {k}", len(d[k]), len(old[k]))
    write_json(RAW / "cda.json", d, indent=0)
    return len(d["schemes"]) + len(d["illegal"])


def do_rda(client):
    d, old = rda.fetch(client), read_json(RAW / "rda.json") or {"approved": [], "illegal": []}
    for k in ("approved", "illegal"):
        guard(f"RDA {k}", len(d[k]), len(old[k]))
    write_json(RAW / "rda.json", d, indent=0)
    return len(d["approved"]) + len(d["illegal"])


def do_zameen(client):
    old = read_json(RAW / "projects.json", [])
    rows = zameen.fetch(client, old)
    guard("projects", len(rows), len(old))
    write_json(RAW / "projects.json", rows, indent=0)
    return len(rows)


def do_osm(client):
    d, old = osm.fetch(client), read_json(RAW / "osm.json") or {"places": []}
    guard("places", len(d["places"]), len(old["places"]))
    write_json(RAW / "osm.json", d)
    return len(d["places"]) + len(d["pois"])


def do_phata(client):
    rows = phata.fetch(client)
    guard("PHATA schemes", len(rows), len(read_json(RAW / "phata.json", [])))
    write_json(RAW / "phata.json", rows, indent=0)
    return len(rows)


def do_pbs(client):
    write_json(RAW / "rent_index.json", pbs.fetch(client, read_json(RAW / "rent_index.json")), indent=0)
    return 1


def do_overture(client):
    rows = overture.fetch(client)
    guard("Overture places", len(rows), len(read_json(RAW / "overture.json", [])))
    if not rows:
        raise SourceError("Overture returned nothing usable")
    write_json(RAW / "overture.json", rows, indent=0)
    return len(rows)


SOURCES = {"cda": do_cda, "rda": do_rda, "phata": do_phata, "graana": do_graana, "zameen": do_zameen, "osm": do_osm, "pbs": do_pbs, "overture": do_overture}


def due(name, status, today):
    """Slow sources, and those run by volunteers, are asked less often."""
    at = (status.get(name) or {}).get("at")
    return not at or (today - dt.date.fromisoformat(at[:10])).days >= EVERY.get(name, 0)


def run(wanted, client=None, sources=SOURCES):
    status, failed = read_json(RAW / "status.json", {}), []
    for name in wanted:
        print(f"{name} ...", flush=True)
        try:
            n = sources[name](client or Client())
            status[name] = {"at": now(), "n": n}
        except Exception as e:  # any failure keeps the last good snapshot
            if not isinstance(e, SourceError):
                traceback.print_exc()
            print(f"::warning title={name} not refreshed::{e}", flush=True)
            status[name] = {**status.get(name, {}), "failed": now(), "why": str(e)[:200]}
            failed.append(name)
        write_json(RAW / "status.json", status, indent=1)
    return failed


def main(argv):
    unknown = [a for a in argv if a not in SOURCES]
    if unknown:
        raise SystemExit(f"Unknown source: {', '.join(unknown)}. Choose from: {', '.join(SOURCES)}")
    status, today = read_json(RAW / "status.json", {}), dt.datetime.now(dt.timezone.utc).date()
    wanted = argv or [n for n in SOURCES if due(n, status, today)]
    failed = run(wanted)
    build.main()
    if failed:
        print("kept the last good copy of:", ", ".join(failed))
    if wanted and len(failed) == len(wanted):
        raise SystemExit("Every source failed.")  # turns the job red so the owner gets an email


if __name__ == "__main__":
    main(sys.argv[1:])
