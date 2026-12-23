import datetime as dt
import json
import pathlib
import tempfile
import unittest
from unittest import mock

from pipeline import build, legal, names, pricing, refresh
from pipeline.common import SourceError


class Names(unittest.TestCase):
    def test_same(self):
        for a, b in (("Bahria Town Phase- VIII", "Bahria Town Phase 8"), ("Soan Garden", "Soan Garden Housing Scheme"), ("Safari Villas-I", "Safari Villas 1"), ("Ghauri Garden", "Ghouri Gardens")):
            self.assertEqual(names.key(a), names.key(b))

    def test_different(self):
        for a, b in (("Taj Residencia", "Taj Residencia (Lotus Block)"), ("G-11/2", "G-11"), ("G-11/2", "G-11/3"), ("Al-Rehman City", "Rehman City"), ("Bahria Phase 8, Sector I", "Bahria Phase 8, Sector 1"),
                     ("Bahria Phase 8, Sector M", "Bahria Phase 8, Sector S"), ("University Town", "New University Town"), ("Jinnah Garden", "Jinnah Garden, Phase-I")):
            self.assertNotEqual(names.key(a), names.key(b))

    def test_official(self):
        for a, b in (("Abdullah Garden, Kurri Road", "abdullah garden"), ("Muslim Town Simly Dam Road", "muslim town"), ("Jinnah Garden, Phase-I", "jinnah garden phase 1")):
            self.assertEqual(names.official_key(a), b)

    def test_people(self):
        for n in ("Land Subdivision of Mr. Some One", "Land Sub Division Some One", "Some One Land Sub Division", "Raja Some (Land Sub Division)", "X Extension (Land Sub Division) Some One"):
            self.assertTrue(names.is_private_person(n), n)
        for n in ("Gallop Greens Farm Houses", "Safa Valley (Land sub-division)", "Land Sub Division Usman Block - Phase-4", "Blue World City", "Taj Residencia", "Raja Town"):
            self.assertFalse(names.is_private_person(n), n)


class Legal(unittest.TestCase):
    def test_cda(self):
        for lop, noc, v in (("Approved", "Issued", "noc"), ("Approved", "Approved", "noc"), ("Approved", "Not Issued", "plan"), ("Approved", None, "plan"), ("Provisional Approval", "Not Issued", "plan"),
                            ("Approved", "Cancelled", "revoked"), ("Cancelled", "Not Issued", "revoked")):
            self.assertEqual(legal.cda_verdict(lop, noc), v, (lop, noc))

    def test_rda(self):
        for note, v in (("final noc issued over an area measuring 3671.41 kanals", "noc"), ("lop approved over an area of 2424.70 kanal, whereas sanction letter withdrawn.", "revoked"),
                        ("approved by tma potohar town (also advertised illegally as rawal city) illegal", "revoked"), ("approved by tma over 7148 kanala but extension is illegal", "plan"),
                        ("extension & sector 4 is illegal", "plan"), ("final sanction is not granted.", "plan"), ("", "plan")):
            self.assertEqual(legal.rda_verdict(note), v, note)
        self.assertTrue(legal.partial_warning("but extension is illegal"))


def rec(i, by, name, verdict):
    return {"id": i, "by": by, "name": name, "key": names.official_key(name), "verdict": verdict, "words": ""}


class Matching(unittest.TestCase):
    def matcher(self, *r, aliases=None):
        return build.Matcher(list(r), aliases or {}, [])

    def test_illegal_counts_only_in_its_own_city(self):
        m = self.matcher(rec("1", "RDA", "Palm City", "illegal"))
        self.assertEqual(len(m.exact("Palm City", "Rawalpindi")), 1)
        self.assertEqual(m.exact("Palm City", "Islamabad"), [])

    def test_disagreement_is_said_out_loud(self):
        r = [rec("1", "CDA", "X Town", "illegal"), rec("2", "RDA", "X Town", "noc")]
        self.assertEqual(build.verdict_for(r, "Islamabad"), "mixed")

    def test_empty_alias_means_never(self):
        m = self.matcher(rec("1", "RDA", "Bahria Town", "illegal"), aliases={"Bahria Town": []})
        self.assertEqual(m.exact("Bahria Town", "Rawalpindi"), [])

    def test_similar_is_only_a_hint(self):
        m = self.matcher(rec("1", "RDA", "Taj Residencia (Lotus Block)", "illegal"))
        self.assertEqual(m.exact("Taj Residencia", "Rawalpindi"), [])
        self.assertEqual(len(m.similar("Taj Residencia")), 1)


def ad(i, price, sqft=1125, area=1, purpose="buy", kind="house", beds=3, posted="2026-12-01"):
    return {"id": str(i), "purpose": purpose, "type": kind, "area_id": area, "area": "A", "city": "Islamabad", "price": price, "size": 5, "unit": "marla", "sqft": sqft, "beds": beds, "baths": 2, "posted": posted, "slug": None}


class Pricing(unittest.TestCase):
    def test_repeats_keep_the_newest(self):
        out = pricing.dedupe([ad(1, 2e7), ad(2, 2e7, posted="2026-12-09"), ad(3, 2.1e7)])
        self.assertEqual(sorted(x["id"] for x in out), ["2", "3"])

    def test_typing_mistakes(self):
        good, bad = pricing.split_suspect([ad(i, 2e7 + i * 1e5) for i in range(6)] + [ad(9, 650000), ad(10, 4.5e8, sqft=450)])
        self.assertEqual({x["id"] for x in bad}, {"9", "10"})
        self.assertEqual(len(good), 6)

    def test_estimate_never_replaces_a_real_price(self):
        p = {"prices": {"buy": {"3": {"mid": 2e7, "n": 5}, "2": {"mid": 1e7, "n": 1}}, "rent": {"4": {"mid": 100000, "n": 4}}}}
        pricing.add_estimates(p, {"rate": 0.04})
        self.assertEqual(p["prices"]["est"], {"rent": {"3": 67000}, "buy": {"4": 30000000}})
        self.assertNotIn("3", p["prices"]["rent"])


class Refresh(unittest.TestCase):
    def test_one_failure_keeps_the_rest(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(refresh, "RAW", pathlib.Path(d)):
            (pathlib.Path(d) / "status.json").write_text(json.dumps({"a": {"at": "2026-12-01T00:00:00Z", "n": 5}}))

            def broken(client):
                raise SourceError("down")
            failed = refresh.run(["a", "b"], client=object(), sources={"a": broken, "b": lambda c: 7})
            s = json.loads((pathlib.Path(d) / "status.json").read_text())
        self.assertEqual(failed, ["a"])
        self.assertEqual((s["a"]["at"], s["a"]["why"]), ("2026-12-01T00:00:00Z", "down"))  # the old date stays
        self.assertEqual(s["b"]["n"], 7)

    def test_sudden_drop_is_refused(self):
        with self.assertRaises(SourceError):
            refresh.guard("x", 100, 1000)
        refresh.guard("x", 700, 1000)


class History(unittest.TestCase):
    def test_trend_needs_two_weeks(self):
        p = [{"id": "a1", "kind": "area"}]
        build.add_trends(p, [["2026-12-01", "a1", "100", 1, 1], ["2026-12-05", "a1", "110", 1, 1], ["2026-12-09", "a1", "120", 1, 1]])
        self.assertNotIn("trend", p[0])
        build.add_trends(p, [["2026-12-01", "a1", "100", 1, 1], ["2026-12-05", "a1", "", 1, 1], ["2026-12-09", "a1", "120", 1, 1], ["2026-12-20", "a1", "130", 1, 1]])
        self.assertEqual(p[0]["trend"][-1], ["2026-12-20", 130])


class Extra(unittest.TestCase):
    def test_overture_only_fills_gaps(self):
        osm = [{"k": "hospital", "name": "A", "lat": 33.7, "lng": 73.05}]
        near, far, other = ({"k": k, "name": n, "lat": lat, "lng": 73.05} for k, n, lat in (("hospital", "A again", 33.7005), ("hospital", "B", 33.71), ("school", "C", 33.7)))
        self.assertEqual([p["name"] for p in build.merge_pois(osm, [near, far, other])], ["A", "B", "C"])

    def test_phata_never_outranks_a_warning(self):
        r = [rec("1", "PHATA", "X", "gov"), rec("2", "RDA", "X", "illegal")]
        self.assertEqual(build.verdict_for(r, "Rawalpindi"), "illegal")

    def test_slow_sources_wait(self):
        today, s = dt.date(2026, 12, 23), {k: {"at": "2026-12-17T00:00:00Z"} for k in refresh.SOURCES}
        self.assertEqual([k for k in refresh.SOURCES if refresh.due(k, s, today)], ["cda", "rda", "graana", "zameen"])
        self.assertTrue(refresh.due("pbs", {}, today))


class RealData(unittest.TestCase):
    """The files the site will actually serve."""

    @classmethod
    def setUpClass(cls):
        cls.out = build.build(build.load(), build.load_curated())
        cls.places = {p["id"]: p for p in cls.out["app"]["places"]}

    def test_every_link_between_files_holds(self):
        ids = {r["id"] for r in self.out["records"]}
        self.assertEqual(len(ids), len(self.out["records"]))
        for p in self.places.values():
            self.assertLessEqual(set(p["records"]) | set(p["similar"]), ids)
        self.assertLessEqual({h[0] for h in self.out["homes"]}, set(self.places))
        self.assertLessEqual({f["properties"]["pid"] for f in self.out["shapes"]["features"]}, set(self.places))

    def test_counts_add_up(self):
        for p in self.places.values():
            if p["kind"] == "area":
                self.assertEqual(p["sale"] + p["rent"], sum(h[0] == p["id"] for h in self.out["homes"]))
        c = self.out["app"]["counts"]
        self.assertEqual(c["homes"] + c["old"] + c["repeats"] + c["suspect"] + c["unplaced"], c["listed"])

    def test_no_unchecked_pin_on_a_blamed_scheme(self):
        ok = build.load_curated()["placed"]
        for p in self.places.values():
            if p["kind"] == "scheme" and p["verdict"] in ("illegal", "revoked", "mixed"):
                self.assertIn(p["name"], ok)

    def test_no_notice_is_shown_twice(self):
        for x in [*self.places.values(), *self.out["records"]]:
            t = [n["text"] for n in x.get("notices", [])]
            self.assertEqual(len(t), len(set(t)), x["name"])

    def test_no_rentals_among_project_units(self):
        self.assertFalse([p["name"] for p in self.places.values() for u in p.get("units", []) if "rent" in u[1].lower().split()])

    def test_no_people_or_phone_numbers(self):
        self.assertFalse([r["name"] for r in self.out["records"] if names.is_private_person(r["name"])])
        self.assertNotRegex(json.dumps(self.out), r"\+92\d{9}|\b03\d{9}\b")


if __name__ == "__main__":
    unittest.main()
