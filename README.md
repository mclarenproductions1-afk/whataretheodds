# The Odds

A single-page site that turns real national mortality data into a personal,
statistical *memento mori*. Enter your **age**, **sex**, and **country**, and it
shows your probability of dying in the next **hour, day, week, month, and year** —
with an animated odds meter, real-world comparisons, and a live "since you arrived"
counter.

It's a **static, client-side** site: no backend, no API calls at runtime, no
tracking. Everything runs in the browser from one bundled data file, so it hosts
for free on GitHub Pages, Netlify, or Vercel.

> **This is a statistical estimate for a population, not a prediction about you.**
> The numbers are 2023 period-life-table averages and know nothing of your health,
> habits, or luck. See [`methodology.html`](methodology.html).

---

## Data

| | |
|---|---|
| **Source** | UN DESA, Population Division — [World Population Prospects 2024](https://population.un.org/wpp/) |
| **Table** | Complete (single-age) life tables, Medium variant |
| **Value** | `qx` — probability of dying between exact age *x* and *x*+1 |
| **Reference year** | 2023 (latest estimate) |
| **Coverage** | 237 countries & areas, ages 0–99, male / female / average |
| **License** | [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/) |

The UN's raw life tables are ~190 MB compressed per sex. The build script filters
them to the 2023 values and bundles the result into a single **~490 KB
`data/mortality.json`** that ships with the site.

### Deriving shorter timeframes

A life table only gives an **annual** probability. Assuming a constant force of
mortality across the year, the probability of dying within a fraction *t* of a year is:

```
P(die within t years) = 1 − (1 − qx) ^ t
```

with `t = 1/8766` (hour), `1/365.25` (day), `7/365.25` (week), `1/12` (month), `1` (year).
Full write-up and caveats in [`methodology.html`](methodology.html).

---

## Project structure

```
index.html            Calculator (landing + animated results, one page)
methodology.html      How the numbers are made + FAQ
about.html            What it is and why
assets/
  styles.css          Design system (dark, Fraunces/Inter/JetBrains Mono)
  app.js              Calculator logic, animations, risk-reactive color
data/
  mortality.json      Bundled UN WPP 2024 qx data (generated)
data-build/
  build_data.py       One-off script that regenerates mortality.json
```

No build step and no dependencies are needed to run or deploy the site — the data
file is already committed.

---

## Run locally

The page fetches `data/mortality.json`, so it needs to be served over HTTP (opening
`index.html` via `file://` will fail on that fetch):

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Deploy

It's plain static files — deploy the repo root as-is:

- **GitHub Pages** — push to a repo, enable Pages on the branch root.
- **Netlify / Vercel** — "new project" from the repo; no build command, publish
  directory is the root.

---

## Rebuilding the data (optional)

Only needed to refresh to a newer WPP release. Requires `python3` and `curl`:

```bash
python3 data-build/build_data.py
```

It downloads the male/female single-age life tables from the UN, filters to the
reference year, and rewrites `data/mortality.json`. Use `ODDS_CACHE=/path` to point
the ~380 MB of source downloads somewhere outside the repo.

---

## Attribution

Data © United Nations, Department of Economic and Social Affairs, Population
Division (2024). *World Population Prospects 2024*. Used under
[CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/). The United
Nations does not endorse this project; any errors in derivation or presentation
are the author's.
