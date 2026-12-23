"""Parsers, checked against real pages saved on 23 Dec 2026 (personal details removed)."""
import datetime as dt
import io
import json
import pathlib
import unittest
import urllib.error

from pipeline.common import Client, SourceError, robots_allows, robots_rules
from pipeline.sources import cda, graana, osm, overture, pbs, phata, rda, zameen

FIX = pathlib.Path(__file__).parent / "fixtures"


def page(name):
    return (FIX / name).read_text(encoding="utf-8")


class Cda(unittest.TestCase):
    def test_status_and_missing_badge(self):
        s = {x["name"]: x for x in cda.parse_schemes(page("cda_schemes.html"))}
        self.assertEqual((s["AGOCHS, Phase-I"]["lop"], s["AGOCHS, Phase-I"]["noc"]), ("Cancelled", "Not Issued"))
        self.assertEqual(s["Park View City Housing Scheme"]["kanal"], 1067.9)
        # Tele Town has no NOC badge. It must not borrow the next scheme's.
        self.assertEqual((s["Tele Town"]["lop"], s["Tele Town"]["noc"], s["Tele Town"]["road"]), ("Approved", None, "Dharwala Road"))

    def test_illegal_list(self):
        rows = cda.parse_illegal(page("cda_illegal.html"))
        self.assertEqual(sum(r["zone"] == "2" for r in rows), 7)
        self.assertIn({"name": "Faisal Margalla City, A-17", "zone": "2"}, rows)

    def test_changed_page_is_an_error_not_an_empty_list(self):
        class Empty:
            def get(self, url):
                return "<html>new design</html>"
        with self.assertRaises(SourceError):
            cda.fetch(Empty())


class Rda(unittest.TestCase):
    def test_rows(self):
        rows, total, pages = rda.parse(page("rda.json"))
        self.assertEqual((total, pages), (78, 7))
        self.assertEqual(rows[0]["name"], "Pakistan Employees Cooperative Housing Society (PECHS)")
        self.assertEqual(rows[0]["note"], "lop approved on area of 3489 kanals.")

    def test_reads_every_page_and_drops_people(self):
        class Fake:
            def get(self, url):
                n = int(url.split("=")[1])
                names = [["A Town", "Land Subdivision of Mr. Some Person"], ["B Town"]][n - 1]
                return json.dumps({"societies": [{"name": x, "location": "", "status": "", "statusDescription": ""} for x in names], "totalSocieties": 3, "totalPages": 2})
        d = rda.fetch(Fake(), log=lambda *_: None)
        self.assertEqual([r["name"] for r in d["illegal"]], ["A Town", "B Town"])
        self.assertEqual(d["private"], 2)


class Graana(unittest.TestCase):
    def test_listing(self):
        rows, total = graana.parse_search(page("graana_search.html"))
        self.assertEqual(len(rows), 4)
        self.assertGreater(total, 1000)
        r = next(x for x in rows if x["id"] == "1580756")
        self.assertEqual((r["purpose"], r["type"], r["area"], r["city"], r["price"], r["sqft"], r["beds"]), ("buy", "house", "F-10", "Islamabad", 180000000, 4500.0, 5))
        self.assertEqual(r["slug"], "1-kanal-house-sale-f-10-islamabad-1580756")

    def test_no_contact_details_are_kept(self):
        rows, _ = graana.parse_search(page("graana_search.html"))
        self.assertEqual(set(rows[0]), {"id", "purpose", "type", "area_id", "area", "city", "price", "size", "unit", "sqft", "beds", "baths", "posted", "slug"})

    @staticmethod
    def site(total, broken=()):
        """A small stand-in for graana.com with `total` homes for sale in Islamabad and nothing else."""
        class Fake:
            seen = []

            def get(self, url):
                self.seen.append(url)
                n = int(url.split("page=")[1]) if "page=" in url else 1
                if (n in broken or "all" in broken) and "/area/" not in url:
                    return "<html>Checking your browser</html>"
                mine = total if "/sale/" in url and "islamabad" in url else 0
                ads = [{"id": i, "purpose": "buy", "subtype": "house", "price": "100", "size": "5", "sizeUnit": "marla", "bed": 3, "bath": 2, "createdAt": "2026-12-01", "area": {"id": 7, "name": "X"},
                        "city": {"id": 1}, "phone": "secret"} for i in range((n - 1) * 30, min(n * 30, mine))]
                pp = {"properties": ads, "propertiesCount": mine}
                if "/area/" in url:
                    a = int(url.split("/area/")[1].split("/")[0])
                    pp = {"areaGuide": {"name": "X", "lat": None if a == 7 else 33.6, "lon": None if a == 7 else 73.0, "city_name": "Islamabad", "parent_id": 9 if a == 7 else None}}
                return '<script id="__NEXT_DATA__" type="application/json">' + json.dumps({"props": {"pageProps": pp}}) + "</script>"
        return Fake()

    def test_reads_every_page_and_then_stops(self):
        for total, pages in ((0, 1), (30, 1), (31, 2), (75, 3)):
            f = self.site(total)
            f.seen.clear()
            self.assertEqual(len(graana.fetch_listings(f, log=lambda *_: None)), total)
            self.assertEqual(sum("/sale/" in u and "islamabad" in u for u in f.seen), pages, total)

    def test_one_bad_page_is_skipped_but_a_blocked_site_is_an_error(self):
        self.assertEqual(len(graana.fetch_listings(self.site(90, broken=(2,)), log=lambda *_: None)), 60)
        with self.assertRaises(SourceError):
            graana.fetch_listings(self.site(90, broken=("all",)), log=lambda *_: None)

    def test_area_without_a_position_brings_its_parent(self):
        areas = graana.fetch_areas(self.site(0), {7}, {}, log=lambda *_: None)
        self.assertEqual(set(areas), {"7", "9"})
        self.assertEqual(areas["9"]["lat"], 33.6)

    def test_security_page_is_not_zero_listings(self):
        self.assertEqual(graana.parse_search("<html>Just a moment...</html>"), (None, None))


class Zameen(unittest.TestCase):
    def test_list(self):
        rows, pages = zameen.parse_list(page("zameen_list.html"))
        self.assertEqual(rows[0]["url"], "https://www.zameen.com/new-projects/mall_35-1714/")
        self.assertEqual(pages, 6)

    def test_project(self):
        p = zameen.parse_project(page("zameen_project.html"))
        self.assertAlmostEqual(p["lat"], 33.6155, 3)
        self.assertEqual({u["type"] for u in p["units"]}, {"flat"})  # shops are left out
        two = [u for u in p["units"] if u["beds"] == 2]
        self.assertEqual(min(u["price_min"] for u in two), 6300000)

    def test_recent_pages_are_not_read_again(self):
        lst, prj = page("zameen_list.html"), page("zameen_project.html")
        seen = []

        class Fake:
            def get(self, url):
                seen.append(url)
                return lst if "?page=" in url else prj
        day = dt.date(2026, 12, 23)
        quiet = {"log": lambda *_: None}
        first = zameen.fetch(Fake(), [], today=day, **quiet)
        self.assertTrue(first)
        seen.clear()
        zameen.fetch(Fake(), first, today=day + dt.timedelta(days=3), **quiet)
        self.assertFalse([u for u in seen if "?page=" not in u])
        zameen.fetch(Fake(), first, today=day + dt.timedelta(days=14), **quiet)
        self.assertTrue([u for u in seen if "?page=" not in u])


class Osm(unittest.TestCase):
    def test_rings_join_or_are_dropped(self):
        self.assertEqual(osm.join_rings([[(0, 0), (1, 0)], [(1, 1), (1, 0)], [(1, 1), (0, 0)]]), [[(0, 0), (1, 0), (1, 1), (0, 0)]])
        self.assertEqual(osm.join_rings([[(0, 0), (1, 0), (1, 1)]]), [])


class NewSources(unittest.TestCase):
    def test_phata_keeps_only_this_map(self):
        rows = phata.parse("<ul><li>ADS-I Rawalpindi</li><li>ADS Taxila</li><li>ADS Attock</li><li>ADS-I Jhelum</li><li><a href='/'>Rawalpindi</a></li></ul>")
        self.assertEqual([r["name"] for r in rows], ["ADS-I Rawalpindi", "ADS Taxila"])

    def test_pbs_newest_month_first(self):
        t = 'month:"Oct 2026",\r\n review:"https://www.pbs.gov.pk/a.pdf", month: "December 2025", \r\n review: "b.docx", month:"Nov 2026", review:"https://www.pbs.gov.pk/c.pdf"'
        self.assertEqual(pbs.reviews(t), [("2026-11", "https://www.pbs.gov.pk/c.pdf"), ("2026-10", "https://www.pbs.gov.pk/a.pdf"), ("2025-12", "https://www.pbs.gov.pk/b.docx")])

    def test_pbs_reads_the_urban_row(self):
        t = "51 House rent 19.2558 185.29 185.29 175.49  + 0.00  + 5.58 \n51 House Rent 8.6110 196.76 196.76 184.43  + 0.00  + 6.69"
        self.assertEqual(pbs.parse_rent(t), {"index": 185.29, "year_ago": 175.49, "change": 5.58})
        for bad in ("House rent 19.2558 185.29 185.29 175.49 + 0.00 + 9.58", "House Rent 8.6110 196.76 196.76 184.43 + 0.00 + 6.69", ""):
            with self.assertRaises(SourceError):
                pbs.parse_rent(bad)

    def test_pbs_same_month_is_not_downloaded_again(self):
        class Fake:
            def get(self, url, **kw):
                assert url == pbs.PAGE
                return 'month:"Nov 2026", review:"x.pdf"'
        old = {"month": "2026-11", "change": 5.58}
        self.assertIs(pbs.fetch(Fake(), old, log=lambda *_: None), old)

    def place(self, name="City Hospital", cat="hospital", conf=.95, licence=overture.LICENCE, lat=33.7, **q):
        return {"geometry": {"coordinates": [73.05, lat]}, "properties": {"names": {"primary": name}, "basic_category": cat, "confidence": conf,
                "sources": [{"license": licence}], "emails": ["a@b.c"], "phones": ["+923001234567"], **q}}

    def test_overture_is_strict_and_drops_contacts(self):
        self.assertEqual(overture.parse([self.place(), self.place()]), [{"k": "hospital", "name": "City Hospital", "lat": 33.7, "lng": 73.05}])
        for bad in (self.place(conf=.89), self.place("Prime Ultrasound Clinic"), self.place("Star School Coaching", "education"), self.place(licence="Apache-2.0"), self.place(lat=31.5),
                    self.place("Hospital 03001234567"), self.place(operating_status="permanently_closed"), self.place(cat="restaurant")):
            self.assertEqual(overture.parse([bad]), [])


class Polite(unittest.TestCase):
    ROBOTS = "User-agent: *\nDisallow: /api/\nDisallow: /*?*sort=\nDisallow: /Islamabad*\nAllow: /api/ok\n\nUser-agent: Bad\nDisallow: /"

    def test_robots(self):
        r = robots_rules(self.ROBOTS)
        for path, ok in (("/sale/x/?page=2", True), ("/api/x", False), ("/api/ok", True), ("/x?a=1&sort=2", False), ("/Islamabad-3-1.html", False), ("/new-projects/islamabad-3-1/", True)):
            self.assertEqual(robots_allows(r, path), ok, path)

    def test_client_obeys_robots_and_refusals(self):
        calls = []

        def opener(req, timeout):
            calls.append(req.full_url)
            if req.full_url.endswith("robots.txt"):
                return io.BytesIO(self.ROBOTS.encode())
            raise urllib.error.HTTPError(req.full_url, 403, "no", {}, None)
        c = Client(opener=opener, sleep=lambda s: None)
        with self.assertRaises(SourceError):
            c.get("https://x.pk/api/secret")
        self.assertEqual(calls, ["https://x.pk/robots.txt"])  # the page itself was never asked for
        with self.assertRaises(SourceError):
            c.get("https://x.pk/page")
        self.assertEqual(len(calls), 2)  # refused once, not tried again


if __name__ == "__main__":
    unittest.main()
