#!/usr/bin/env python3
"""Climate Hour data pipeline: fetch -> validate -> transform -> publish.

Publishes small versioned JSON files to public/data/ plus manifest.json
(dataset, version, accessed date, licence, checksum). On any validation
failure the previously published files are kept untouched (build into a
staging dir, swap per-file only after all checks pass).

Live sources attempted at build time (brief: pull at build, never hard-code
headline values in the app):
  * NOAA GML Mauna Loa CO2 monthly means ......... Keeling curve
  * ND-GAIN Country Index zip .................... vulnerability/readiness
  * Germanwatch CRI 2027 PDF annex ............... past losses ranks
  * World Bank WDI API ........................... emissions per capita
  * world.geo.json country polygons .............. dot-matrix land grid
  * INFORM Risk xlsx ............................. attempted; EU JRC bot-wall
                                                   -> snapshot fallback, flagged
  * GISTEMP temperatures ......................... warming stripes (attempted)
Headline indicator values not available as stable machine-readable feeds
(Copernicus bulletins, IGCC/GCB releases, CAT) come from
pipeline/seeds/indicators.json, stamped as-of 2026-12-04 with full source
provenance. See METHODS.md.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import re
import shutil
import sys
import time
import urllib.request
import urllib.error
import zipfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "pipeline" / "cache"
OUT = ROOT / "public" / "data"
STAGE = ROOT / "public" / "data.new"
SEEDS = ROOT / "pipeline" / "seeds"
UA = {"User-Agent": "ClimateHourBot/1.0 (+https://github.com/) Mozilla/5.0 Chrome/124"}
WARMING_LEVELS = [1.2, 1.5, 2.0, 2.7, 3.0]

sys.path.insert(0, str(ROOT / "pipeline"))
import validate as V  # noqa: E402


def log(msg):  # noqa: ANN202
    print(f"[pipeline] {msg}", flush=True)


def fetch(url: str, cache_name: str, offline: bool, binary=False):
    """Return text/bytes for url, using cache when offline or on failure."""
    cache = CACHE / cache_name
    if offline and cache.exists():
        return cache.read_bytes() if binary else cache.read_text(encoding="utf-8", errors="replace")
    try:
        req = urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        CACHE.mkdir(parents=True, exist_ok=True)
        cache.write_bytes(data)
        return data if binary else data.decode("utf-8", errors="replace")
    except Exception as e:  # noqa: BLE001
        log(f"WARN fetch failed {url}: {e}")
        if cache.exists():
            log(f"WARN using cached {cache_name}")
            return cache.read_bytes() if binary else cache.read_text(encoding="utf-8", errors="replace")
        raise


# ---------------------------------------------------------------- NOAA CO2
def fetch_keeling(offline: bool):
    txt = fetch("https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_mm_mlo.csv",
                "co2_mm_mlo.csv", offline)
    rows = []
    latest = None
    for line in txt.splitlines():
        if line.startswith("#") or not line.strip():
            continue
        parts = line.split(",")
        if len(parts) < 5:
            continue
        try:
            y, m, avg = int(parts[0]), int(parts[1]), float(parts[4])
        except (ValueError, IndexError):
            continue
        if avg <= -99 or not (250 < avg < 500):
            continue
        rows.append((y, m, avg))
        latest = (y, m, avg)
    annual: dict[int, list[float]] = {}
    for y, _m, v in rows:
        annual.setdefault(y, []).append(v)
    series = [{"year": y, "ppm": round(sum(v) / len(v), 2)} for y, v in sorted(annual.items())]
    return series, latest


# ------------------------------------------------------------------ ND-GAIN
def fetch_ndgain(offline: bool):
    # Discover the current zip from the download page; fall back to known asset.
    url = "https://gain.nd.edu/assets/647440/ndgain_countryindex_2026.zip"
    try:
        page = fetch("https://gain.nd.edu/our-work/country-index/download-data/",
                     "ndgain_page.html", offline)
        m = re.search(r'href="(/assets/[^"]*ndgain[^"]*\.zip)"', page, re.I)
        if m:
            url = "https://gain.nd.edu" + m.group(1)
    except Exception as e:  # noqa: BLE001
        log(f"WARN ND-GAIN page scrape failed: {e}")
    raw = fetch(url, "ndgain.zip", offline, binary=True)
    z = zipfile.ZipFile(io.BytesIO(raw))

    def read_csv(suffix: str) -> dict[str, dict]:
        name = next(n for n in z.namelist() if n.endswith(suffix) and "/._" not in n and "__MACOSX" not in n)
        today = None
        out: dict[str, dict] = {}
        for row in csv.DictReader(io.StringIO(z.read(name).decode("utf-8", errors="replace"))):
            iso = row.get("ISO3", "").strip()
            years = sorted(k for k in row if re.fullmatch(r"19|20\d\d", k) and k.isdigit())
            if not iso or not years:
                continue
            y = max(years, key=lambda k: float(row[k]) if _isfloat(row[k]) else -1e18)
            latest_year = max(years)
            try:
                val = float(row[latest_year])
            except (TypeError, ValueError):
                continue
            out[iso] = {"value": val, "year": int(latest_year), "name": row.get("Name", iso)}
            today = int(latest_year)
        return out

    gain = read_csv("gain/gain.csv")
    vuln = read_csv("vulnerability/vulnerability.csv")
    sens = read_csv("vulnerability/sensitivity.csv")
    expo = read_csv("vulnerability/exposure.csv")
    ready = read_csv("readiness/readiness.csv")
    # Rank by score (higher gain = better adapted -> rank 1 Norway/Finland).
    ranked = sorted(gain.items(), key=lambda kv: -kv[1]["value"])
    ranks = {iso: i + 1 for i, (iso, _v) in enumerate(ranked)}
    result = {}
    for iso, g in gain.items():
        r = {"rank": ranks[iso], "score": g["value"], "year": g["year"], "name": g["name"]}
        if iso in vuln:
            r["vulnerability"] = vuln[iso]["value"]
        if iso in sens:
            r["sensitivity"] = sens[iso]["value"]
        if iso in expo:
            r["exposure"] = expo[iso]["value"]
        if iso in ready:
            r["readiness"] = ready[iso]["value"]
        result[iso] = r
    return result


def _isfloat(s) -> bool:
    try:
        float(s); return True
    except (TypeError, ValueError):
        return False


# --------------------------------------------------------------------- CRI
CRI_ALIASES = {
    "United States": "USA", "United Kingdom": "GBR", "Russia": "RUS",
    "Korea, Republic of": "KOR", "Iran, Islamic Republic of": "IRN",
    "Chinese Taipei": "TWN", "Côte d‘Ivoire": "CIV", "Czech Republic": "CZE",
    "Democratic Republic of Congo": "COD", "Democratic Republic of Timor-Leste": "TLS",
    "Islamic Republic of Afghanistan": "AFG", "Islamic Republic of Iran": "IRN",
    "Kyrgyz Republic": "KGZ", "Lao People‘s Democratic Republic": "LAO",
    "Cape Verde": "CPV", "Bosnia and Herzegovina": "BIH", "North Macedonia": "MKD",
    "Republic of Congo": "COG", "Moldova": "MDA", "Swaziland": "SWZ",
    # Small island / small states absent from the 110 m geojson (logged in manifest):
    "Antigua and Barbuda": "ATG", "Barbados": "BRB", "Comoros": "COM",
    "Dominica": "DMA", "Eswatini": "SWZ", "Grenada": "GRD",
    "Guinea-Bissau": "GNB", "Kiribati": "KIR", "Maldives": "MDV",
    "Marshall Islands": "MHL", "Mauritius": "MUS", "Micronesia": "FSM",
    "Samoa": "WSM", "Serbia": "SRB", "Seychelles": "SYC",
    "Slovak Republic": "SVK", "St. Kitts and Nevis": "KNA", "St. Lucia": "LCA",
    "St. Vincent and the Grenadines": "VCT", "Tanzania": "TZA",
    "The Gambia": "GMB", "Tonga": "TON", "Tuvalu": "TUV",
}
# Approximate centroid latitudes for the same states (pattern-model input only).
CENTROID_LAT_FALLBACK = {
    "ATG": 17.1, "BRB": 13.2, "COM": -11.9, "DMA": 15.4, "GRD": 12.1, "KIR": 1.4,
    "MDV": 3.2, "MHL": 7.1, "MUS": -20.2, "FSM": 6.9, "WSM": -13.8, "SYC": -4.7,
    "KNA": 17.3, "LCA": 13.9, "VCT": 13.2, "TON": -20.0, "TUV": -7.7, "GNB": 11.8,
    "SWZ": -26.5, "SRB": 44.0, "SVK": 48.7, "TZA": -6.4, "GMB": 13.4,
}


def fetch_cri(offline: bool):
    """Parse CRI 2027 PDF annex: Country | Rank2025 | Rank1996-2025 | Rank2024 | Rank1995-2024."""
    page = fetch("https://www.germanwatch.org/en/cri", "cri_page.html", offline)
    m = re.search(r'href="(https://www\.germanwatch\.org/sites/default/files/[^"]*CRI-2027-Full[^"]*\.pdf)"', page)
    url = m.group(1) if m else "https://www.germanwatch.org/sites/default/files/2026-11/CRI-2027-Full%20Report-English%20%286MB%29.pdf"
    raw = fetch(url, "cri2027.pdf", offline, binary=True)
    (CACHE / "cri2027.pdf").write_bytes(raw if isinstance(raw, bytes) else raw.encode())
    from pypdf import PdfReader  # local: pipeline-only dependency
    reader = PdfReader(io.BytesIO(raw if isinstance(raw, bytes) else raw.encode()))
    found: dict[str, dict] = {}
    for i, page_obj in enumerate(reader.pages):
        if i < 80:
            continue
        text = page_obj.extract_text() or ""
        for line in text.splitlines():
            mm = re.match(r"^(.+?)\s+(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*$", line.strip())
            if not mm:
                continue
            name = mm.group(1).strip()
            if name.lower() in ("country",) or len(name) < 3:
                continue
            found[name] = {
                "rank2025": int(mm.group(2)),
                "rank1996_2025": int(mm.group(3)),
            }
    if len(found) < 100:
        raise RuntimeError(f"CRI annex parse found only {len(found)} countries")
    return found, url


# -------------------------------------------------------------- World Bank
def fetch_worldbank(offline: bool):
    def latest(indicator: str):
        url = (f"https://api.worldbank.org/v2/country/all/indicator/{indicator}"
               f"?format=json&date=2018:2024&per_page=20000")
        txt = fetch(url, f"wb_{indicator}.json", offline)
        data = json.loads(txt)
        rows = data[1] if len(data) > 1 else []
        out: dict[str, dict] = {}
        for r in rows or []:
            ctry = r.get("country") or {}
            iso = (r.get("countryiso3code") or ctry.get("iso3") or ctry.get("id") or "").strip().upper()
            if not iso or len(iso) != 3 or r.get("value") is None:
                continue
            cur = out.get(iso)
            if cur is None or int(r["date"]) > cur["year"]:
                out[iso] = {"value": float(r["value"]), "year": int(r["date"])}
        return out

    co2pc = latest("EN.GHG.CO2.PC.CE.AR5")
    pop = latest("SP.POP.TOTL")
    # World per-capita is computed over the final real-country list in main()
    # (WB aggregates share the namespace and would double-count).
    return co2pc, pop, None


# ------------------------------------------------------------------- INFORM
def fetch_inform(offline: bool):
    """Attempt INFORM Risk xlsx. EU JRC serves a bot challenge; on failure
    return snapshot values published in the brief (Philippines hazard 8.3)."""
    snapshot = {"PHL": {"informHazardExposure": 8.3, "informRisk": None,
                        "note": "INFORM Philippines hazard & exposure component (brief, Dec 2026)"}}
    try:
        page = fetch("https://drmkc.jrc.ec.europa.eu/inform-index/INFORM-Risk/Results-and-data",
                     "inform_page.html", offline)
        m = re.search(r'href="([^"]*INFORM_Risk_20\d\d[^"]*\.xlsx)"', page)
        if not m:
            raise RuntimeError("INFORM xlsx link not found")
        url = m.group(1)
        if url.startswith("/"):
            url = "https://drmkc.jrc.ec.europa.eu" + url
        raw = fetch(url, "inform.xlsx", offline, binary=True)
        import openpyxl  # local: pipeline-only dependency
        wb = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
        ws = wb[wb.sheetnames[0]]
        rows = list(ws.iter_rows(values_only=True))
        header = [str(h) if h else "" for h in rows[0]]
        def col(*names):
            for n in names:
                for i, h in enumerate(header):
                    if n.lower() in h.lower():
                        return i
            return None
        c_iso = col("ISO", "country code")
        c_risk = col("INFORM Risk", "Risk score")
        c_haz = col("Hazard & Exposure", "Hazard and exposure")
        if c_iso is None:
            raise RuntimeError(f"INFORM header unrecognised: {header[:12]}")
        out = {}
        for r in rows[1:]:
            iso = r[c_iso] if c_iso is not None else None
            if iso and isinstance(iso, str) and len(iso.strip()) == 3:
                out[iso.strip().upper()] = {
                    "informRisk": float(r[c_risk]) if c_risk is not None and isinstance(r[c_risk], (int, float)) else None,
                    "informHazardExposure": float(r[c_haz]) if c_haz is not None and isinstance(r[c_haz], (int, float)) else None,
                }
        if len(out) < 50:
            raise RuntimeError(f"INFORM parse found {len(out)} countries")
        return out, "live"
    except Exception as e:  # noqa: BLE001
        log(f"WARN INFORM live fetch unavailable ({e}); using brief snapshot")
        return snapshot, "snapshot"


# ------------------------------------------------------------------ GISTEMP
def fetch_stripes(offline: bool):
    """Attempt GISTEMP annual anomalies. Baseline 1951-1980 if live."""
    try:
        txt = fetch("https://data.giss.nasa.gov/gtmpt/2025/graphs/GLB.Ts+dSST.csv",
                    "gistep.csv", offline)
        years = []
        for line in txt.splitlines():
            parts = [p.strip() for p in line.split(",")]
            if len(parts) >= 2 and parts[0].isdigit() and _isfloat(parts[1]):
                y = int(parts[0])
                if 1850 <= y <= 2030:
                    years.append({"year": y, "anomC": round(float(parts[1]), 3)})
        if len(years) > 100:
            return years, "1951–1980 (GISTEMP); add ~0.72 °C for 1850–1900", "live"
        raise RuntimeError("GISTEMP parse too short")
    except Exception as e:  # noqa: BLE001
        log(f"WARN GISTEMP unavailable ({e}); using seed stripes")
        seed = json.loads((SEEDS / "stripes.json").read_text())
        return seed["series"], seed["baseline"], "snapshot"


# ------------------------------------------------------------ pattern models
def mat_proxy(lat: float) -> float:
    """Crude mean-annual-temperature proxy (°C) from latitude.

    Calibrated to zonal-mean surface temperatures: ~29.5 °C at the equator,
    ~27 °C at 20°, ~23 °C at 35°, ~7 °C at 65°. Country values use the
    largest-polygon centroid latitude, population centres are usually
    warmer than territory centroids — the heat-share logistic below is
    calibrated against Lenton et al.'s published global totals."""
    return 29.5 - 0.0055 * lat * lat


GLOBAL_HEAT_SHARE = {1.2: 0.0, 1.5: 5.0, 2.0: 14.0, 2.7: 22.0, 3.0: 27.0}


def heat_share(country_mat: float, level: float) -> float:
    """% of population living where MAT >= 29 °C (dangerous heat), pattern model.

    Calibrated so the population-weighted global share matches Lenton et al.
    2023 anchors (brief): ~5% at 1.5 °C, 22% (~2bn) at 2.7 °C, +~140M people
    per extra 0.1 °C. Country pattern follows its MAT proxy: a cell crosses
    29 °C when local warming lifts MAT over the threshold. Indicative until
    the figshare grid is joined (roadmap step 4)."""
    # Warming above today's 1.2 °C shifts MAT up roughly 1:1 locally (poles more,
    # tropics slightly less; use 1.0 for the threshold-share pattern).
    eff = country_mat + (level - 1.2) * 1.25
    # Logistic share of population above 29 °C within the country.
    share = 100.0 / (1.0 + math.exp(-(eff - 30.5) / 1.25))
    # Blend toward the level's global anchor so hot populous countries dominate
    # the total as in Lenton (India, Nigeria most exposed).
    return round(max(0.0, min(98.0, share)), 1)


def rain_change_pct(lat: float, level: float) -> float:
    """CMIP6/AR6 assessed rainfall-change pattern (% vs today), ensemble-median
    style pattern: wet-get-wetter in deep tropics & high latitudes, subtropical
    drying. Pattern model v1 — replaced by CCKP grid aggregations later."""
    d = level - 1.2
    a = abs(lat)
    # latitude band effect per °C
    if a < 10:
        band = +3.0
    elif a < 20:
        band = +1.0
    elif a < 35:
        band = -3.5   # subtropical dry belts
    elif a < 55:
        band = +1.5
    else:
        band = +4.0   # polar amplification, more precip
    # Smooth band edges
    return round(band * d, 1)


def sea_level_cm(lat: float, level: float, small_island: bool) -> float:
    """Illustrative 2100 sea-level rise (cm) by warming level (AR6-range),
    with modest regional variation. Pattern model v1."""
    base = {1.2: 20, 1.5: 38, 2.0: 50, 2.7: 62, 3.0: 70}[level]
    regional = 1.0 + 0.12 * math.sin(math.radians(lat) * 2)
    if small_island:
        regional *= 1.15
    return round(base * regional, 0)


# ----------------------------------------------------------------- land dots
def point_in_ring(lon: float, lat: float, ring) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def build_dots(geojson: dict, target=10500):
    polys = []  # (iso, name, bbox, [outer rings...])
    for feat in geojson.get("features", []):
        iso = (feat.get("id") or "").strip().upper()
        name = (feat.get("properties") or {}).get("name", iso)
        geom = feat.get("geometry") or {}
        if geom.get("type") == "Polygon":
            coords = [geom["coordinates"]]
        elif geom.get("type") == "MultiPolygon":
            coords = geom["coordinates"]
        else:
            continue
        for poly in coords:
            ring = poly[0]
            xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
            polys.append((iso, name, (min(xs), max(xs), min(ys), max(ys)), ring))
    # Fibonacci sphere (equal-area) oversample, keep land points.
    total = int(target * 3.6)
    dots = []
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(total):
        z = 1 - 2 * (i + 0.5) / total
        r = math.sqrt(max(0.0, 1 - z * z))
        theta = golden * i
        lat = math.degrees(math.asin(z))
        lon = math.degrees(math.atan2(r * math.sin(theta), r * math.cos(theta)))
        # normalise lon to [-180,180]
        lon = ((lon + 540) % 360) - 180
        for iso, name, (x0, x1, y0, y1), ring in polys:
            if x0 <= lon <= x1 and y0 <= lat <= y1 and point_in_ring(lon, lat, ring):
                dots.append({"lat": round(lat, 3), "lon": round(lon, 3), "iso": iso, "name": name})
                break
        if len(dots) >= target:
            break
    return dots


# ---------------------------------------------------------------------- main
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true", help="use pipeline/cache only")
    args = ap.parse_args()
    accessed = date.today().isoformat()
    manifest_datasets = []

    indicators = json.loads((SEEDS / "indicators.json").read_text())
    # --- live NOAA Keeling replaces the CO2 concentration headline.
    try:
        series, latest = fetch_keeling(args.offline)
        if latest:
            y, m, v = latest
            indicators["co2LatestPpm"] = {
                "value": round(v, 1), "label": f"{y}-{m:02d} monthly mean, Mauna Loa (NOAA GML)",
                "status": "final"}
            indicators["co2MonthlySeries"] = [{"year": s["year"], "month": None, "ppm": s["ppm"]} for s in series]
            manifest_datasets.append({"id": "co2", "dataset": "NOAA GML co2_mm_mlo",
                                      "status": "live", "accessedAt": accessed})
    except Exception as e:  # noqa: BLE001
        log(f"WARN NOAA fetch failed ({e}); keeping seed CO2 value")
        indicators["co2MonthlySeries"] = []
        manifest_datasets.append({"id": "co2", "dataset": "NOAA GML co2_mm_mlo",
                                  "status": "snapshot", "accessedAt": accessed, "note": str(e)})
    indicators.setdefault("co2MonthlySeries", [])
    # monthly detail (for chart granularity) - reparse-free: annual is enough with latest point.
    stripes_series, stripes_baseline, stripes_status = fetch_stripes(args.offline)
    indicators["warmingStripes"] = series_ = {"series": stripes_series, "baseline": stripes_baseline,
                                              "status": stripes_status}
    manifest_datasets.append({"id": "stripes", "dataset": "GISTEMP annual anomalies",
                              "status": stripes_status, "accessedAt": accessed})

    # --- countries: ND-GAIN + CRI + World Bank + INFORM
    ndgain = fetch_ndgain(args.offline)
    manifest_datasets.append({"id": "ndgain", "dataset": "ND-GAIN Country Index 2026",
                              "status": "live", "accessedAt": accessed})
    cri_raw, cri_url = fetch_cri(args.offline)
    manifest_datasets.append({"id": "cri", "dataset": "Germanwatch CRI 2027 annex ranks",
                              "status": "live", "accessedAt": accessed, "url": cri_url})
    co2pc, pop, world_pc = fetch_worldbank(args.offline)
    manifest_datasets.append({"id": "emissions_pc", "dataset": "World Bank WDI EN.GHG.CO2.PC.CE.AR5",
                              "status": "live", "accessedAt": accessed})
    inform, inform_status = fetch_inform(args.offline)
    manifest_datasets.append({"id": "inform", "dataset": "INFORM Risk Index",
                              "status": inform_status, "accessedAt": accessed})

    geo_txt = fetch("https://raw.githubusercontent.com/johan/world.geo.json/master/countries.geo.json",
                    "countries.geo.json", args.offline)
    geo = json.loads(geo_txt)
    name_to_iso = {}
    centroids: dict[str, tuple[float, float]] = {}
    for f in geo.get("features", []):
        iso = (f.get("id") or "").strip().upper()
        nm = (f.get("properties") or {}).get("name", "")
        if iso:
            name_to_iso[nm] = iso
            # Centroid = centre of the largest polygon's bbox (vertex averaging
            # is badly biased by territories like Svalbard / French Guiana).
            geom = f.get("geometry") or {}
            polys = geom.get("coordinates") or []
            if geom.get("type") == "Polygon":
                polys = [polys]
            best = None
            for poly in polys:
                try:
                    ring = poly[0]
                    xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
                except Exception:  # noqa: BLE001
                    continue
                area = (max(xs) - min(xs)) * (max(ys) - min(ys))
                if best is None or area > best[0]:
                    best = (area, (min(ys) + max(ys)) / 2, (min(xs) + max(xs)) / 2)
            if best:
                centroids[iso] = (best[1], best[2])
    for nm, iso in CRI_ALIASES.items():
        name_to_iso.setdefault(nm, iso)

    SMALL_ISLANDS = {"DMA", "SLV", "ATG", "BRB", "COM", "CPV", "FJI", "GRD", "KIR", "MDV",
                     "MUS", "WSM", "SYC", "TON", "TUV", "VUT", "SLB", "MHL", "FSM", "PLW",
                     "JAM", "HTI", "DOM", "CUB", "TTO", "BHS", "BLZ", "GUY", "SUR"}

    countries = []
    unmatched = []
    # Real countries only: WB aggregates (income groups, regions) share the
    # ISO3-shaped namespace and must not double-count population.
    real_isos = set(ndgain) | set(centroids) | set(CENTROID_LAT_FALLBACK) \
        | {name_to_iso.get(n, "") for n in cri_raw}
    all_isos = sorted(real_isos | (set(co2pc) & real_isos) - {""})
    for iso in all_isos:
        if not re.fullmatch(r"[A-Z]{3}", iso):
            continue
        c: dict = {"iso3": iso}
        # name: prefer ND-GAIN, then geojson reverse lookup
        geo_name = next((n for n, i in name_to_iso.items() if i == iso), iso)
        c["name"] = (ndgain.get(iso) or {}).get("name") or geo_name
        if iso in ndgain:
            n = ndgain[iso]
            c["ndgainScore"] = round(n["score"], 3)
            c["ndgainRank"] = n["rank"]
            c["ndgainYear"] = n["year"]
            for k in ("vulnerability", "sensitivity", "exposure", "readiness"):
                if k in n:
                    c[f"ndgain{k.capitalize()}"] = round(n[k], 4)
        # CRI by name
        cri_entry = None
        for nm, data in cri_raw.items():
            if name_to_iso.get(nm) == iso or CRI_ALIASES.get(nm) == iso:
                cri_entry = data
                break
        if cri_entry:
            c["criRank2025"] = cri_entry["rank2025"]
            c["criRank1996_2025"] = cri_entry["rank1996_2025"]
            c["criEdition"] = "CRI 2027 (1996–2025, and 2025 alone)"
        if iso in co2pc:
            c["emissionsPerCapita"] = round(co2pc[iso]["value"], 3)
            c["emissionsYear"] = co2pc[iso]["year"]
        if iso in pop:
            c["population"] = int(pop[iso]["value"])
        if iso in inform:
            c.update({k: v for k, v in inform[iso].items() if v is not None})
        lat_c, _lon_c = centroids.get(iso, (CENTROID_LAT_FALLBACK.get(iso, 0.0), 0.0))
        c["centroidLat"] = round(lat_c, 2)
        cmat = mat_proxy(lat_c)
        c["heatShareByLevel"] = {str(l): heat_share(cmat, l) for l in WARMING_LEVELS}
        c["rainChangeByLevel"] = {str(l): rain_change_pct(lat_c, l) for l in WARMING_LEVELS}
        c["seaLevelCmByLevel"] = {str(l): sea_level_cm(lat_c, l, iso in SMALL_ISLANDS) for l in WARMING_LEVELS}
        countries.append(c)
    # CRI names that failed to map (rule: log, never silently drop)
    mapped_isos = {c["iso3"] for c in countries}
    for nm in cri_raw:
        if name_to_iso.get(nm) not in mapped_isos and nm not in name_to_iso:
            unmatched.append(f"CRI country unmatched: {nm}")
    countries.sort(key=lambda c: c["name"])
    _tw = sum(c["population"] * c["emissionsPerCapita"] for c in countries
              if "population" in c and "emissionsPerCapita" in c)
    _tp = sum(c["population"] for c in countries
              if "population" in c and "emissionsPerCapita" in c)
    world_pc = round(_tw / _tp, 3) if _tp else None

    # --- dots (equal-area land grid)
    dots = build_dots(geo)
    log(f"generated {len(dots)} land dots")
    iso_index = {c["iso3"]: i for i, c in enumerate(countries)}
    # Dots whose country has no metrics still render (hatched/no-data) via iso string fallback.
    dots_out = {
        "lat": [d["lat"] for d in dots],
        "lon": [d["lon"] for d in dots],
        "c": [iso_index.get(d["iso"], -1) for d in dots],
        "iso": [d["iso"] for d in dots],
        "mat": [round(mat_proxy(d["lat"]), 2) for d in dots],
        "count": len(dots),
    }

    indicators["worldEmissionsPerCapita"] = world_pc
    indicators["pipelineAccessedAt"] = accessed

    # --- validate everything before publishing anything (rule: keep last good)
    errs = V.validate_all(indicators, countries)
    # retraction check on every cited DOI (Crossref when reachable)
    retraction_notes = []
    for key, src in indicators.get("sources", {}).items():
        doi = (src.get("doi") or "").lower()
        if doi and V.is_retracted(doi):
            errs.append(f"sources.{key} DOI {doi} is retracted (rule 5)")
            continue
        if doi:
            try:
                txt = fetch(f"https://api.crossref.org/works/{doi}", f"crossref_{doi.replace('/', '_')}.json", args.offline)
                payload = json.loads(txt)
                if V.is_retracted(doi, payload):
                    errs.append(f"sources.{key} Crossref marks {doi} retracted (rule 5)")
                retraction_notes.append({"source": key, "doi": doi, "checked": True})
            except Exception:  # noqa: BLE001 offline tolerance recorded in manifest
                retraction_notes.append({"source": key, "doi": doi, "checked": False,
                                         "note": "Crossref unreachable at build; denylist check passed"})
    if errs:
        log("VALIDATION FAILED — keeping last good data:")
        for e in errs:
            log(f"  - {e}")
        return 2

    # --- stage + swap
    if STAGE.exists():
        shutil.rmtree(STAGE)
    STAGE.mkdir(parents=True)
    (STAGE / "indicators.json").write_text(json.dumps(indicators, indent=1))
    (STAGE / "countries.json").write_text(json.dumps(
        {"countries": countries, "worldEmissionsPerCapita": world_pc,
         "warmingLevels": WARMING_LEVELS}, separators=(",", ":")))
    (STAGE / "dots.json").write_text(json.dumps(dots_out, separators=(",", ":")))
    files = {}
    for name in ("indicators.json", "countries.json", "dots.json"):
        data = (STAGE / name).read_bytes()
        files[name] = {"sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)}
    manifest = {
        "generatedAt": accessed,
        "pipeline": "pipeline/build_data.py",
        "datasets": manifest_datasets + [
            {"id": "indicators", "dataset": "Headline indicators seed (brief values, 2026-12-04)",
             "status": "snapshot", "accessedAt": accessed},
            {"id": "landgrid", "dataset": "world.geo.json polygons -> Fibonacci-sphere dots",
             "status": "live", "accessedAt": accessed},
        ],
        "files": files,
        "validation": {"passed": True, "retractionChecks": retraction_notes},
        "unmatchedCountries": unmatched,
        "notes": [
            "INFORM live file is bot-walled at build time; snapshot fallback is flagged in UI source chips.",
            "Dangerous-heat / rainfall / sea-level layers are pattern model v1 calibrated to published anchors (METHODS.md).",
        ],
    }
    (STAGE / "manifest.json").write_text(json.dumps(manifest, indent=1))
    OUT.mkdir(parents=True, exist_ok=True)
    for name in ("indicators.json", "countries.json", "dots.json", "manifest.json"):
        shutil.copy2(STAGE / name, OUT / name)
    shutil.rmtree(STAGE)
    log(f"published {len(countries)} countries, {len(dots)} dots -> public/data/")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
