/* =========================================================================
   THE ODDS — calculator
   Client-side only. Loads data/mortality.json (UN WPP 2024 single-age qx),
   derives per-timeframe odds, and renders an animated result.
   ========================================================================= */
(() => {
  "use strict";

  const YEAR_HOURS = 365.25 * 24;                 // 8766
  const YEAR_SECONDS = 365.25 * 24 * 3600;        // 31,557,600
  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const PERIODS = [
    { key: "hour",  label: "Next hour",  years: 1 / YEAR_HOURS },
    { key: "day",   label: "Next day",   years: 1 / 365.25 },
    { key: "week",  label: "Next week",  years: 7 / 365.25 },
    { key: "month", label: "Next month", years: 1 / 12 },
    { key: "year",  label: "Next year",  years: 1 },
  ];

  // Curated "1-in-N" reference events for the comparison card. Spread across
  // magnitudes; playful with a couple of clearly-labelled real-world hazards.
  const REFERENCES = [
    { n: 6,          emoji: "🎲", text: "rolling a <b>six</b> on a single die" },
    { n: 37,         emoji: "🎡", text: "hitting your number on a <b>roulette</b> wheel" },
    { n: 52,         emoji: "🃏", text: "drawing the <b>ace of spades</b> from a shuffled deck" },
    { n: 216,        emoji: "🎲", text: "rolling <b>three sixes</b> in a row" },
    { n: 1000,       emoji: "🎯", text: "a literal <b>one-in-a-thousand</b> shot" },
    { n: 5005,       emoji: "🂡", text: "being dealt a <b>full house</b> in five cards" },
    { n: 55000,      emoji: "⚡", text: "being <b>struck by lightning</b> this year (illustrative)" },
    { n: 649740,     emoji: "👑", text: "being dealt a <b>royal flush</b> in five cards" },
    { n: 1200000,    emoji: "🦈", text: "the lifetime odds of a <b>fatal shark attack</b> (illustrative)" },
    { n: 13983816,   emoji: "🎟️", text: "winning a <b>6-from-49 lottery</b> jackpot" },
    { n: 45000000,   emoji: "☄️", text: "the rough odds of a <b>meteorite strike</b> (illustrative)" },
    { n: 292201338,  emoji: "🏆", text: "winning the <b>Powerball</b> jackpot" },
  ];

  // ---- math / format helpers ------------------------------------------------
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  // probability of dying within `years` given annual qx, constant-hazard model
  const periodProb = (qx, years) => 1 - Math.pow(1 - qx, years);

  function toFixedSig(x, sig) {
    if (!isFinite(x) || x === 0) return "0";
    const d = sig - 1 - Math.floor(Math.log10(Math.abs(x)));
    return x.toFixed(clamp(d, 0, 18));
  }

  function humanCount(n) {
    if (!isFinite(n)) return "∞";
    if (n < 1000) return Math.round(n).toLocaleString("en-US");
    if (n < 1e6) return Number(n.toPrecision(3)).toLocaleString("en-US");
    const units = [
      [1e12, "trillion"], [1e9, "billion"], [1e6, "million"],
    ];
    for (const [base, name] of units) {
      if (n >= base) {
        const v = n / base;
        const s = v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
        return `${parseFloat(s)} ${name}`;
      }
    }
    return Math.round(n).toLocaleString("en-US");
  }

  function formatPct(p) {
    const pct = p * 100;
    if (pct >= 1) return `${toFixedSig(pct, 3)}%`;
    return `${toFixedSig(pct, 2)}%`;
  }

  // piecewise log meter scale: anchors evenly spaced 0..1 across these p values
  const METER_ANCHORS = [1e-7, 1e-5, 1e-3, 2e-2, 0.5];
  function meterPos(p) {
    const lp = Math.log10(clamp(p, METER_ANCHORS[0], METER_ANCHORS[METER_ANCHORS.length - 1]));
    const seg = 1 / (METER_ANCHORS.length - 1);
    for (let i = 0; i < METER_ANCHORS.length - 1; i++) {
      const a = Math.log10(METER_ANCHORS[i]);
      const b = Math.log10(METER_ANCHORS[i + 1]);
      if (lp <= b || i === METER_ANCHORS.length - 2) {
        const f = (lp - a) / (b - a);
        return clamp((i + clamp(f, 0, 1)) * seg, 0, 1);
      }
    }
    return 1;
  }

  // ---- risk-reactive accent color ------------------------------------------
  const COLOR_STOPS = [
    [0.0,  [152, 52, 54]],
    [0.35, [92, 58, 54]],
    [0.6,  [45, 92, 58]],
    [0.8,  [24, 90, 57]],
    [1.0,  [4, 80, 58]],
  ];
  function riskColor(annual) {
    const t = clamp(
      (Math.log10(annual) - Math.log10(1.5e-4)) /
      (Math.log10(0.3) - Math.log10(1.5e-4)),
      0, 1
    );
    let hsl = COLOR_STOPS[COLOR_STOPS.length - 1][1];
    for (let i = 0; i < COLOR_STOPS.length - 1; i++) {
      const [t0, c0] = COLOR_STOPS[i];
      const [t1, c1] = COLOR_STOPS[i + 1];
      if (t <= t1) {
        const f = (t - t0) / (t1 - t0);
        hsl = [lerp(c0[0], c1[0], f), lerp(c0[1], c1[1], f), lerp(c0[2], c1[2], f)];
        break;
      }
    }
    return hsl;
  }
  function setAccent(annual) {
    const root = document.documentElement.style;
    if (annual == null) {
      root.setProperty("--accent", "#e9c46a");
      root.setProperty("--accent-soft", "rgba(233,196,106,0.16)");
      root.setProperty("--accent-glow", "rgba(233,196,106,0.34)");
      return;
    }
    const [h, s, l] = riskColor(annual);
    root.setProperty("--accent", `hsl(${h} ${s}% ${l}%)`);
    root.setProperty("--accent-soft", `hsla(${h}, ${s}%, ${l}%, 0.16)`);
    root.setProperty("--accent-glow", `hsla(${h}, ${s}%, ${Math.max(40, l - 4)}%, 0.36)`);
  }

  // ---- generic tween --------------------------------------------------------
  function tween(from, to, dur, ease, onUpdate, onDone) {
    if (REDUCED) { onUpdate(to); onDone && onDone(); return; }
    const t0 = performance.now();
    function frame(now) {
      const t = clamp((now - t0) / dur, 0, 1);
      onUpdate(lerp(from, to, ease(t)));
      if (t < 1) requestAnimationFrame(frame);
      else onDone && onDone();
    }
    requestAnimationFrame(frame);
  }

  // ==========================================================================
  // App
  // ==========================================================================
  let DATA = null;
  let liveRAF = null;

  const $ = (sel, ctx = document) => ctx.querySelector(sel);

  function flagEmoji(iso2) {
    if (!iso2 || iso2.length !== 2) return "";
    const A = 0x1f1e6;
    return String.fromCodePoint(
      A + iso2.toUpperCase().charCodeAt(0) - 65,
      A + iso2.toUpperCase().charCodeAt(1) - 65
    );
  }

  function guessCountry() {
    try {
      const region =
        (new Intl.Locale(navigator.language).region) ||
        (navigator.language.split("-")[1]);
      if (region) {
        const hit = DATA.countries.find((c) => c.iso2 === region.toUpperCase());
        if (hit) return hit.iso3;
      }
    } catch (e) { /* noop */ }
    return DATA.qx.USA ? "USA" : DATA.countries[0].iso3;
  }

  function getQx(iso3, sex, age) {
    const rec = DATA.qx[iso3];
    if (!rec) return null;
    const a = clamp(Math.round(age), 0, DATA.meta.max_age);
    if (sex === "a") return (rec.m[a] + rec.f[a]) / 2;
    return rec[sex][a];
  }

  // ---- form state -----------------------------------------------------------
  const state = { age: 30, sex: "m", country: "USA" };

  function initForm() {
    const sel = $("#country");
    sel.innerHTML = DATA.countries
      .map((c) => `<option value="${c.iso3}">${flagEmoji(c.iso2)}  ${c.name}</option>`)
      .join("");
    state.country = guessCountry();
    sel.value = state.country;

    const age = $("#age");
    const range = $("#ageRange");
    const syncRangeFill = () => {
      range.style.setProperty("--fill", `${(range.value / range.max) * 100}%`);
    };
    const setAge = (v) => {
      v = clamp(parseInt(v, 10) || 0, 0, 99);
      state.age = v;
      age.value = v;
      range.value = v;
      syncRangeFill();
    };
    age.addEventListener("input", () => setAge(age.value));
    range.addEventListener("input", () => setAge(range.value));
    setAge(30);

    $("#sex").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-sex]");
      if (!btn) return;
      state.sex = btn.dataset.sex;
      $("#sex").querySelectorAll("button").forEach((b) =>
        b.setAttribute("aria-pressed", String(b === btn))
      );
    });

    sel.addEventListener("change", () => { state.country = sel.value; });

    $("#form").addEventListener("submit", (e) => { e.preventDefault(); reveal(); });
    $("#country").disabled = false;
  }

  // ---- reveal / results -----------------------------------------------------
  const SEX_WORD = { m: "man", f: "woman", a: "person" };

  function reveal() {
    const annual = getQx(state.country, state.sex, state.age);
    if (annual == null) return;
    const country = DATA.countries.find((c) => c.iso3 === state.country);

    setAccent(annual);
    buildResults(annual, country);

    window.scrollTo({ top: 0, behavior: REDUCED ? "auto" : "smooth" });
    $("#landing").classList.add("leaving");
    const res = $("#results");
    res.classList.add("show");

    setTimeout(() => animateResults(annual), REDUCED ? 0 : 260);
  }

  function recalc() {
    if (liveRAF) cancelAnimationFrame(liveRAF);
    $("#results").classList.remove("show");
    $("#landing").classList.remove("leaving");
    setAccent(null);
    window.scrollTo({ top: 0, behavior: REDUCED ? "auto" : "smooth" });
  }

  function buildResults(annual, country) {
    const word = SEX_WORD[state.sex];
    const meterLabels = ["1 in 10M", "1 in 100k", "1 in 1,000", "1 in 50", "1 in 2"];

    const tfCards = PERIODS.map((p, i) => `
      <div class="tf" style="animation-delay:${0.06 * i + 0.15}s" data-i="${i}">
        <div class="tf-label">${p.label}</div>
        <div class="tf-odds"><span class="in">1 in</span> <span class="n" data-role="n">—</span></div>
        <div class="tf-pct" data-role="pct">—</div>
        <div class="tf-bar" data-role="bar"></div>
      </div>`).join("");

    $("#results").innerHTML = `
      <div class="wrap">
        <p class="res-context">A <b>${state.age}</b>-year-old <b>${word}</b> in
          <b>${country.name}</b> · ${DATA.meta.reference_year} rates</p>

        <div class="hero-result">
          <p class="lede">In the coming year, the odds are</p>
          <div class="hero-odds"><span class="pre">1 in</span><span id="heroN">—</span></div>
          <p class="hero-sub">a <b id="heroPct">—</b> chance of dying in the next 12 months</p>
        </div>

        <p class="sec-h">The odds, by timeframe</p>
        <div class="tf-grid" id="tfGrid">${tfCards}</div>

        <div class="meter-block">
          <p class="sec-h">Where the year places you</p>
          <div class="meter"><div class="marker" id="marker" data-label="—"></div></div>
          <div class="meter-scale">${meterLabels.map((l) => `<span>${l}</span>`).join("")}</div>
        </div>

        <p class="sec-h">Put another way</p>
        <div class="compare" id="compare"></div>

        <div class="live" id="live">
          <div class="live-copy">
            <div class="cmp-kicker">Since you arrived</div>
            <p id="liveCopy">The clock doesn't pause. This is your accumulated probability
              of dying in the time you've spent on this page.</p>
          </div>
          <div class="live-num"><span id="liveN">—</span></div>
        </div>

        <div class="res-actions">
          <button class="btn-ghost" id="recalc" type="button">↺ Change details</button>
          <a class="btn-ghost" href="methodology.html">Read the methodology ↗</a>
        </div>

        <p class="disclaimer">
          These are <b>population averages</b> from ${DATA.meta.reference_year} period life
          tables — a statistical mirror, not a forecast about you. They know nothing of your
          health, habits, or luck. <a href="methodology.html">See how the numbers are made ↗</a>
        </p>
      </div>`;

    $("#recalc").addEventListener("click", recalc);

    // comparison cards
    const nYear = 1 / annual;
    const k = Math.max(1, Math.round(Math.log2(nYear)));
    const nearest = REFERENCES.reduce((best, r) =>
      Math.abs(Math.log10(r.n) - Math.log10(nYear)) <
      Math.abs(Math.log10(best.n) - Math.log10(nYear)) ? r : best
    );
    $("#compare").innerHTML = `
      <div class="cmp-card">
        <span class="cmp-emoji">🪙</span>
        <div class="cmp-kicker">About the same as</div>
        <div class="cmp-text">Calling a coin toss correctly <b>${k} time${k === 1 ? "" : "s"} in a row</b>.</div>
        <div class="cmp-odds">1 in ${humanCount(Math.pow(2, k))}</div>
      </div>
      <div class="cmp-card">
        <span class="cmp-emoji">${nearest.emoji}</span>
        <div class="cmp-kicker">Roughly the odds of</div>
        <div class="cmp-text">${nearest.text.charAt(0).toUpperCase() + nearest.text.slice(1)}.</div>
        <div class="cmp-odds">1 in ${humanCount(nearest.n)}</div>
      </div>`;

    // stash for animation
    $("#results").dataset.annual = String(annual);
  }

  function animateResults(annual) {
    // hero
    const nYear = 1 / annual;
    const heroN = $("#heroN");
    tween(nYear * 6, nYear, 1500, easeOutExpo, (v) => { heroN.textContent = humanCount(v); });
    const heroPct = $("#heroPct");
    tween(0, annual, 1400, easeOutCubic, (v) => { heroPct.textContent = formatPct(v); });

    // timeframe cards
    $("#tfGrid").querySelectorAll(".tf").forEach((card) => {
      const i = +card.dataset.i;
      const p = periodProb(annual, PERIODS[i].years);
      const nEl = card.querySelector('[data-role="n"]');
      const pctEl = card.querySelector('[data-role="pct"]');
      const barEl = card.querySelector('[data-role="bar"]');
      card.classList.add("in");
      const delay = 260 + i * 90;
      setTimeout(() => {
        tween(1 / p * 5, 1 / p, 1200, easeOutExpo, (v) => { nEl.textContent = humanCount(v); });
        tween(0, p, 1100, easeOutCubic, (v) => { pctEl.textContent = formatPct(v); });
        barEl.style.width = `${meterPos(p) * 100}%`;
      }, REDUCED ? 0 : delay);
    });

    // meter marker
    const marker = $("#marker");
    marker.dataset.label = `1 in ${humanCount(nYear)}`;
    requestAnimationFrame(() => {
      setTimeout(() => { marker.style.left = `${meterPos(annual) * 100}%`; }, REDUCED ? 0 : 300);
    });

    // live counter
    startLive(annual);
  }

  function startLive(annual) {
    if (liveRAF) cancelAnimationFrame(liveRAF);
    const liveN = $("#liveN");
    const liveCopy = $("#liveCopy");
    const t0 = performance.now();
    const perYear = annual;
    function fmtElapsed(s) {
      const m = Math.floor(s / 60);
      const sec = Math.floor(s % 60);
      return `${m}:${String(sec).padStart(2, "0")}`;
    }
    function tick(now) {
      const s = Math.max(0.001, (now - t0) / 1000);
      const pAccum = 1 - Math.pow(1 - perYear, s / YEAR_SECONDS);
      const n = 1 / pAccum;
      liveN.innerHTML = `1 in ${humanCount(n)} <span class="u">and falling</span>`;
      liveCopy.textContent =
        `You've been here ${fmtElapsed(s)}. The clock never pauses — this is your ` +
        `accumulated probability of dying in the time you've spent on this page.`;
      liveRAF = requestAnimationFrame(tick);
    }
    if (REDUCED) {
      liveN.innerHTML = `1 in ${humanCount(1 / periodProb(annual, 60 / YEAR_SECONDS))} <span class="u">per minute here</span>`;
    } else {
      liveRAF = requestAnimationFrame(tick);
    }
  }

  // ---- ambient dust canvas --------------------------------------------------
  function initDust() {
    if (REDUCED) return;
    const cv = $("#dust");
    const ctx = cv.getContext("2d");
    let w, h, dots;
    function resize() {
      w = cv.width = window.innerWidth * devicePixelRatio;
      h = cv.height = window.innerHeight * devicePixelRatio;
      const count = Math.min(46, Math.floor(window.innerWidth / 26));
      dots = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: (Math.random() * 1.3 + 0.3) * devicePixelRatio,
        vy: (Math.random() * 0.16 + 0.04) * devicePixelRatio,
        vx: (Math.random() - 0.5) * 0.06 * devicePixelRatio,
        a: Math.random() * 0.4 + 0.15,
      }));
    }
    function draw() {
      ctx.clearRect(0, 0, w, h);
      for (const d of dots) {
        d.y -= d.vy; d.x += d.vx;
        if (d.y < -4) { d.y = h + 4; d.x = Math.random() * w; }
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(233,196,106,${d.a})`;
        ctx.fill();
      }
      requestAnimationFrame(draw);
    }
    resize();
    window.addEventListener("resize", resize);
    draw();
  }

  // ---- boot -----------------------------------------------------------------
  async function boot() {
    initDust();
    try {
      const res = await fetch("data/mortality.json", { cache: "force-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      DATA = await res.json();
      initForm();
    } catch (err) {
      $("#form").innerHTML =
        `<div class="error-banner">Couldn't load the mortality dataset.<br>` +
        `If you opened this file directly, run it from a local web server ` +
        `(e.g. <code>python3 -m http.server</code>) so the browser can fetch the data.</div>`;
      console.error(err);
    } finally {
      const l = $("#loading");
      l.classList.add("hide");
      setTimeout(() => l.remove(), 700);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
