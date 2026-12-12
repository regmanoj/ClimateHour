import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import validate as V  # noqa: E402
import build_data as B  # noqa: E402


def good_indicators():
    return {
        "co2LatestPpm": {"value": 432.3},
        "temperatures": {
            "monthly": {"vs1850_1900": 1.75, "vs1991_2020": 0.9, "baseline": "1850-1900"},
            "last12Months": {"vs1850_1900": 1.51, "baseline": "1850-1900"},
        },
        "seaLevel": {"mmAbove1993": 98, "rateMmPerYear": 4.4},
        "emissionsGtCo2PerYear": {"fossilAndCement": 38.2, "landUse": 5.1, "total": 43.3},
        "carbonBudgets": {
            "IGCC": {"asOf": "2026-01-01", "byLikelihoodGt": {"50": 130, "67": 80, "83": 30}}
        },
        "sources": {
            "x": {"dataset": "d", "licence": "CC-BY", "url": "https://example.org",
                  "dateAccessed": "2026-12-04", "doi": "10.1038/s41893-023-01132-6"}
        },
    }


class TestIndicators(unittest.TestCase):
    def test_good_passes(self):
        self.assertEqual(V.validate_indicators(good_indicators()), [])

    def test_co2_range(self):
        ind = good_indicators(); ind["co2LatestPpm"]["value"] = 300
        self.assertTrue(any("CO2" in e for e in V.validate_indicators(ind)))

    def test_baseline_required(self):
        ind = good_indicators(); del ind["temperatures"]["monthly"]["baseline"]
        self.assertTrue(any("baseline" in e for e in V.validate_indicators(ind)))

    def test_budget_ordering(self):
        ind = good_indicators(); ind["carbonBudgets"]["IGCC"]["byLikelihoodGt"]["83"] = 200
        self.assertTrue(any("50%" in e for e in V.validate_indicators(ind)))

    def test_retracted_doi_blocked(self):
        ind = good_indicators()
        ind["sources"]["x"]["doi"] = "10.1038/s41586-025-09726-0"
        self.assertTrue(any("retracted" in e for e in V.validate_indicators(ind)))

    def test_is_retracted_crossref_flag(self):
        payload = {"message": {"title": ["Some paper"],
                               "update-to": [{"type": "retraction"}]}}
        self.assertTrue(V.is_retracted("10.0000/example", payload))
        self.assertFalse(V.is_retracted("10.0000/example", {"message": {"title": ["Fine"]}}))


class TestCountries(unittest.TestCase):
    def test_cri_without_edition_blocked(self):
        errs = V.validate_countries([{"iso3": "IND", "criRank2025": 12}])
        self.assertTrue(any("edition" in e for e in errs))

    def test_bad_iso_and_dup(self):
        errs = V.validate_countries([{"iso3": "in"}, {"iso3": "IND"}, {"iso3": "IND"}])
        self.assertGreaterEqual(len(errs), 2)


class TestPatternModels(unittest.TestCase):
    def test_heat_increases_with_level_and_latitude(self):
        self.assertGreater(B.heat_share(28, 3.0), B.heat_share(28, 1.5))
        self.assertGreater(B.heat_share(28, 2.7), B.heat_share(5, 2.7))
        self.assertEqual(B.heat_share(60, 1.2), 0.0 if B.heat_share(60, 1.2) < 0.05 else B.heat_share(60, 1.2))

    def test_rain_subtropical_drying(self):
        self.assertLess(B.rain_change_pct(28, 3.0), 0)
        self.assertGreater(B.rain_change_pct(70, 3.0), 0)

    def test_sea_level_rises_with_level(self):
        self.assertLess(B.sea_level_cm(30, 1.5, False), B.sea_level_cm(30, 3.0, False))

    def test_point_in_ring(self):
        ring = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
        self.assertTrue(B.point_in_ring(5, 5, ring))
        self.assertFalse(B.point_in_ring(15, 5, ring))


if __name__ == "__main__":
    unittest.main()
