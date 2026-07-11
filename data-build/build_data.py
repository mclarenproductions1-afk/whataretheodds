#!/usr/bin/env python3
"""
Build script for "The Odds".

Streams the UN World Population Prospects 2024 single-age (complete) life
tables and extracts the probability of dying (qx) at each exact age 0..100
for the latest estimate year, by country and sex. Emits one bundled JSON
file consumed by the static site at runtime (no backend needed).

Source: UN DESA, Population Division. World Population Prospects 2024.
License: CC BY 3.0 IGO  (https://creativecommons.org/licenses/by/3.0/igo/)

Usage:  python3 data-build/build_data.py
Output: data/mortality.json
"""

import csv
import gzip
import io
import json
import os
import subprocess
import sys
from datetime import datetime, timezone

YEAR = 2023  # latest estimate year in the 1950-2023 file
BASE = ("https://population.un.org/wpp/assets/"
        "Excel Files/1_Indicator (Standard)/CSV_FILES")
FILES = {
    "m": "WPP2024_Life_Table_Complete_Medium_Male_1950-2023.csv.gz",
    "f": "WPP2024_Life_Table_Complete_Medium_Female_1950-2023.csv.gz",
}
# Where the large source .csv.gz files are cached locally (downloaded via curl,
# which has a working cert store, unlike this macOS python build).
CACHE = os.environ.get("ODDS_CACHE", os.path.dirname(__file__))
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "mortality.json")


def ensure_local(filename):
    """Download the gzip file with curl if it is not already cached."""
    path = os.path.join(CACHE, filename)
    if os.path.exists(path) and os.path.getsize(path) > 1_000_000:
        return path
    url = f"{BASE}/{filename}".replace(" ", "%20").replace("(", "%28").replace(")", "%29")
    print(f"  downloading via curl: {filename}", flush=True)
    subprocess.run(
        ["curl", "-sS", "-A", "Mozilla/5.0", "--max-time", "900", url, "-o", path],
        check=True,
    )
    return path

MAX_AGE = 100


def sig(x, n=6):
    """Round to n significant figures, returning a compact float."""
    if x is None:
        return None
    if x == 0:
        return 0.0
    from math import floor, log10
    d = n - 1 - floor(log10(abs(x)))
    return round(x, d)


def stream_rows(path):
    """Yield csv dict rows from a local gzipped CSV."""
    with gzip.open(path, "rt", encoding="utf-8-sig", newline="") as text:
        reader = csv.DictReader(text)
        for row in reader:
            yield row


def collect(sex_key, filename):
    path = ensure_local(filename)
    print(f"[{sex_key}] reading {filename} ...", flush=True)
    countries = {}   # iso3 -> {"name":, "iso2":}
    qx = {}          # iso3 -> [qx at age 0..MAX_AGE]
    seen_rows = 0
    kept = 0
    for row in stream_rows(path):
        seen_rows += 1
        if seen_rows % 500000 == 0:
            print(f"[{sex_key}]   scanned {seen_rows:,} rows, kept {kept:,}", flush=True)
        if row.get("Time") != str(YEAR):
            continue
        if row.get("LocTypeName") != "Country/Area":
            continue
        iso3 = (row.get("ISO3_code") or "").strip()
        if len(iso3) != 3:
            continue
        # AgeGrp is formatted "0", "1-1", ... "100+"; AgeGrpStart is the clean int.
        try:
            age = int(row["AgeGrpStart"])
        except (ValueError, KeyError):
            continue
        if age < 0 or age > MAX_AGE:
            continue
        try:
            q = float(row["qx"])
        except (ValueError, KeyError):
            continue
        if iso3 not in qx:
            qx[iso3] = [None] * (MAX_AGE + 1)
            countries[iso3] = {
                "name": row.get("Location", iso3).strip(),
                "iso2": (row.get("ISO2_code") or "").strip(),
            }
        qx[iso3][age] = q
        kept += 1
    print(f"[{sex_key}] done: {seen_rows:,} rows scanned, "
          f"{len(qx)} countries, {kept:,} qx values", flush=True)
    return countries, qx


def main():
    meta_countries = {}
    per_sex = {}
    for key, fn in FILES.items():
        countries, qx = collect(key, fn)
        per_sex[key] = qx
        for iso3, info in countries.items():
            meta_countries.setdefault(iso3, info)

    # Keep only countries present in BOTH sexes with a full age ladder.
    iso_list = sorted(
        c for c in meta_countries
        if c in per_sex["m"] and c in per_sex["f"]
    )

    def full(series):
        return series is not None and all(v is not None for v in series)

    data_qx = {}
    dropped = []
    for iso3 in iso_list:
        m = per_sex["m"][iso3]
        f = per_sex["f"][iso3]
        if not (full(m) and full(f)):
            dropped.append(iso3)
            continue
        data_qx[iso3] = {
            "m": [sig(v) for v in m],
            "f": [sig(v) for v in f],
        }

    countries_out = [
        {"iso3": iso3,
         "iso2": meta_countries[iso3]["iso2"],
         "name": meta_countries[iso3]["name"]}
        for iso3 in data_qx
    ]
    countries_out.sort(key=lambda c: c["name"])

    out = {
        "meta": {
            "title": "The Odds",
            "source": "UN DESA, Population Division. World Population "
                      "Prospects 2024, Complete (single-age) life tables.",
            "source_url": "https://population.un.org/wpp/",
            "license": "CC BY 3.0 IGO",
            "license_url": "https://creativecommons.org/licenses/by/3.0/igo/",
            "indicator": "qx - probability of dying between exact age x and x+1",
            "reference_year": YEAR,
            "variant": "Medium",
            "max_age": MAX_AGE,
            "country_count": len(countries_out),
            "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "note": "Period life table. Population averages, not personal "
                    "risk. 'Average' sex = mean of male and female qx.",
        },
        "countries": countries_out,
        "qx": data_qx,
    }

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, separators=(",", ":"), ensure_ascii=False)

    size = os.path.getsize(OUT)
    print(f"\nWROTE {OUT}")
    print(f"  countries: {len(countries_out)}")
    if dropped:
        print(f"  dropped (incomplete ladder): {len(dropped)} -> {dropped[:10]}")
    print(f"  file size: {size/1024:.0f} KB")
    # sanity samples
    for iso in ("USA", "JPN", "NGA"):
        if iso in data_qx:
            q40m = data_qx[iso]["m"][40]
            q40f = data_qx[iso]["f"][40]
            print(f"  {iso} qx@40  M={q40m}  F={q40f}")


if __name__ == "__main__":
    sys.exit(main())
