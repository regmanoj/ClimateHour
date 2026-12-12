"""Validation rules for Climate Hour data pipeline.

Implements the ten data-correctness rules from the build brief as executable
checks. A failed check blocks publishing: the caller keeps the last good data.
"""
from __future__ import annotations

import re

ISO3_RE = re.compile(r"^[A-Z]{3}$")

# Kotz, Levermann & Wenz (Nature 2024) was RETRACTED in Dec 2025
# (retraction note: 10.1038/s41586-025-09726-0). Never cite it as evidence.
RETRACTED_DOIS = {
    "10.1038/s41586-025-09726-0",  # the retraction notice itself
    "10.1038/s41586-024-07397-1",  # Kotz et al. 2024 (retracted)
}
RETRACTED_TITLE_FRAGMENTS = [
    "the consequences of climate change for income inequality",
]


class ValidationError(Exception):
    def __init__(self, failures: list[str]):
        self.failures = failures
        super().__init__("; ".join(failures))


def is_retracted(doi: str | None, crossref_payload: dict | None = None) -> bool:
    """True if a DOI is on the denylist or Crossref marks it retracted."""
    if doi and doi.lower() in RETRACTED_DOIS:
        return True
    if crossref_payload:
        msg = crossref_payload.get("message", {})
        title = " ".join(msg.get("title") or []).lower()
        if any(frag in title for frag in RETRACTED_TITLE_FRAGMENTS):
            return True
        # Crossref flags retracted works via update-to / relation entries.
        for upd in msg.get("update-to") or []:
            if str(upd.get("type", "")).lower() == "retraction":
                return True
        relation = msg.get("relation") or {}
        if relation.get("is-retraction-of"):
            return True
    return False


def validate_indicators(ind: dict) -> list[str]:
    errs: list[str] = []
    co2 = ind.get("co2LatestPpm") or {}
    if not (400 <= float(co2.get("value", 0)) <= 450):
        errs.append(f"CO2 concentration {co2.get('value')} outside 400-450 ppm")
    temps = ind.get("temperatures") or {}
    for key in ("monthly", "last12Months"):
        t = temps.get(key) or {}
        if not t.get("baseline"):
            errs.append(f"temperature.{key} missing baseline (rule 1)")
        v = float(t.get("vs1850_1900", 99))
        if not (-1 <= v <= 3):
            errs.append(f"temperature.{key} vs1850-1900 implausible: {v}")
    monthly = temps.get("monthly") or {}
    if "vs1991_2020" in monthly and "vs1850_1900" in monthly:
        if not float(monthly["vs1991_2020"]) < float(monthly["vs1850_1900"]):
            errs.append("monthly vs1991-2020 must be below vs1850-1900 (rule 1)")
    sl = ind.get("seaLevel") or {}
    if not (0 <= float(sl.get("mmAbove1993", -1)) <= 300):
        errs.append("seaLevel mmAbove1993 outside 0-300")
    if not (0 <= float(sl.get("rateMmPerYear", -1)) <= 12):
        errs.append("seaLevel rate outside 0-12 mm/yr")
    em = ind.get("emissionsGtCo2PerYear") or {}
    parts = [em.get("fossilAndCement"), em.get("landUse")]
    if all(isinstance(p, (int, float)) for p in parts):
        if abs(sum(parts) - float(em.get("total", -1))) > 0.25:
            errs.append("emissions total != fossil/cement + landUse")
    for src_name, src in (ind.get("carbonBudgets") or {}).items():
        b = src.get("byLikelihoodGt") or {}
        vals = [b.get("50"), b.get("67"), b.get("83")]
        if any(v is None for v in vals):
            errs.append(f"carbonBudgets.{src_name} missing a likelihood (rule 3)")
        elif not (vals[0] > vals[1] > vals[2] > 0):
            errs.append(f"carbonBudgets.{src_name} must satisfy 50%>67%>83%>0 (rule 3)")
        if not src.get("asOf"):
            errs.append(f"carbonBudgets.{src_name} missing as-of stamp (rule 4)")
    # Rule 10: every headline number carries a source chip target.
    for key, item in (ind.get("sources") or {}).items():
        for field in ("dataset", "licence", "url", "dateAccessed"):
            if not item.get(field):
                errs.append(f"sources.{key} missing {field} (rule 10)")
        doi = item.get("doi")
        if doi and doi.lower() in RETRACTED_DOIS:
            errs.append(f"sources.{key} cites retracted DOI {doi} (rule 5)")
    return errs


def validate_countries(countries: list[dict]) -> list[str]:
    errs: list[str] = []
    seen: set[str] = set()
    for c in countries:
        iso = c.get("iso3", "")
        if not ISO3_RE.match(iso):
            errs.append(f"bad ISO3 {iso!r}")
            continue
        if iso in seen:
            errs.append(f"duplicate ISO3 {iso}")
        seen.add(iso)
        for field, lo, hi in (
            ("ndgainVulnerability", 0, 1),
            ("ndgainSensitivity", 0, 1),
            ("ndgainExposure", 0, 1),
            ("ndgainReadiness", 0, 1),
        ):
            v = c.get(field)
            if v is not None and not (lo <= float(v) <= hi):
                errs.append(f"{iso}.{field}={v} outside {lo}-{hi}")
        for field in ("criRank1996_2025", "criRank2025"):
            v = c.get(field)
            if v is not None and not (1 <= int(v) <= 220):
                errs.append(f"{iso}.{field}={v} outside 1-220")
            if v is not None and not c.get("criEdition"):
                errs.append(f"{iso} has CRI rank without edition (rule 8)")
        v = c.get("emissionsPerCapita")
        if v is not None and not (0 <= float(v) <= 100):
            errs.append(f"{iso}.emissionsPerCapita={v} implausible")
    return errs


def validate_all(indicators: dict, countries: list[dict]) -> list[str]:
    return validate_indicators(indicators) + validate_countries(countries)
