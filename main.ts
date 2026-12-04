// Undervisited Radar — rank the eligible Roblox games most likely to pass
// 100,000 visits within 30 days of the snapshot.
//
// Idea in one paragraph: a breakout needs (a) a daily level already close to
// the ~3,300 visits/day the 30-day window requires, (b) a rising trend that
// has lasted long enough to be believed, and (c) staying power (favorites
// share, session length). A single-day spike, a launch with only 1-3 days of
// history, or a flat game that "might" take off later are all weak evidence,
// so they are discounted hard. Revision 2 adds six recency/shape features:
// acceleration (late slope minus whole-window slope), peak recency, the last
// day's share of the window, the fraction of day-to-day moves that go up,
// the per-game week-over-week log ratio, and the coefficient of variation of
// the non-zero days. The score below is a small logistic model whose weights
// were fitted on the 12 public practice snapshots (2,325 eligible games, 68
// breakouts); the numbers in MU/SD/W are those fitted constants. A second,
// separate signal is the whole platform's drift: in a week where nothing
// broke out the platform's total daily visits barely moved, so when the
// second half of the window is under 1.075x the first half we answer with
// an empty list (an empty list scores 1 on a no-breakout week and any pick
// scores 0).
//
// Pure Node.js stdlib, no randomness, no clock, no network. Deterministic:
// the same input bytes always produce the same output bytes.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

// --- fitted constants (logistic model on the 12 practice snapshots) --------
// Feature order: log_last3, log_last, b, b7, med, noise, fav, sess,
// log_age, nz, spike, log_visits, log_need_ratio, fade, b_x_level, new,
// new_x_last, fav_x_sess, nz_le3, old_share, accel, peak_rec, last_share,
// up_frac, wk_ratio, cv.
const MU = [2.046495, 2.053134, 0.016294, 0.015594, 0.007029, 0.343197, 0.052467, 13.898710, 1.551636, 11.931613, 1.964741, 3.500540, 1.447745, 0.261212, 0.045848, 0.095484, 0.239515, 0.867821, 0.095484, 0.452244, -0.000699, 0.579785, 0.142685, 0.455682, 0.469517, 0.389075];
const SD = [0.671468, 0.682280, 0.101134, 0.152121, 0.126384, 0.217164, 0.029847, 7.748136, 0.686942, 4.027760, 1.499262, 0.571093, 0.685733, 0.744348, 0.251906, 0.293882, 0.750522, 0.842900, 0.293882, 0.369869, 0.108177, 0.362476, 0.178759, 0.193915, 0.838766, 0.441532];
const W = [0.316358, 0.420768, 0.129263, -0.117671, 0.019608, -0.662772, 0.333422, 0.171795, 0.005334, 0.332532, -0.216810, 0.090832, -0.293755, 0.072645, 0.589505, -0.066403, 0.020688, -0.017807, -0.066403, -0.092625, -0.286318, 0.311060, 0.499215, -0.050060, -0.063664, 0.068913];
const B0 = -4.402096;

// A game with 3 or fewer days of history gets this much subtracted from its
// log-odds: a launch-day level is mostly noise, and in the practice data
// fresh launches crowded the top of the ranking while usually fizzling.
const NEW_PENALTY = 1.8;
// Only games whose breakout probability clears this bar are listed. The bar
// keeps quiet weeks short (2 breakouts -> a long list dilutes the score)
// while viral weeks still fill up to 10 picks. Raised 0.15 -> 0.18 in
// revision 2: the sharper features price probabilities better, so a higher
// bar cuts more false positives in quiet weeks without starving viral ones
// (LOCO mean 0.668 -> 0.687, still 11/12 passing 0.4).
const PROB_BAR = 0.18;
const MAX_PICKS = 10;
// Platform drift below this -> no-breakout week -> empty list.
const PLATFORM_GATE = 1.075;

function log10(x) {
  return Math.log(x) / Math.LN10;
}

// Least-squares slope of y against x (both plain arrays, same length).
function slope(xs, ys) {
  const n = xs.length;
  if (n < 2) return 0;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) * (xs[i] - mx);
  }
  return den === 0 ? 0 : num / den;
}

function meanOf(arr) {
  if (arr.length === 0) return 0;
  let s = 0;
  for (const v of arr) s += v;
  return s / arr.length;
}

// All 20 features for one game, in MU/SD/W order.
function features(g) {
  const dv = Array.isArray(g.daily_visits) ? g.daily_visits : [];
  const n = dv.length;
  const visits = Number(g.visits) || 0;
  const favs = Number(g.favorites) || 0;
  const sess = Number(g.avg_session_min) || 0;
  const age = Math.max(1, Number(g.days_since_release) || 1);

  // Non-zero days, in window order.
  const nzIdx = [];
  const nzVal = [];
  for (let i = 0; i < n; i++) {
    if (dv[i] > 0) {
      nzIdx.push(i);
      nzVal.push(dv[i]);
    }
  }
  const nz = nzIdx.length;

  // Log-linear growth slope over all non-zero days.
  const logVals = nzVal.map((v) => Math.log(v));
  const b = slope(nzIdx, logVals);

  // Same slope, but only over the most recent week (index >= 7).
  const lateIdx = [];
  const lateLog = [];
  for (let k = 0; k < nz; k++) {
    if (nzIdx[k] >= 7) {
      lateIdx.push(nzIdx[k]);
      lateLog.push(logVals[k]);
    }
  }
  const b7 = lateIdx.length >= 2 ? slope(lateIdx, lateLog) : b;

  // Day-to-day log ratios between consecutive non-zero days.
  const ratios = [];
  for (let i = 1; i < n; i++) {
    if (dv[i] > 0 && dv[i - 1] > 0) ratios.push(Math.log(dv[i] / dv[i - 1]));
  }
  const sorted = ratios.slice().sort((a, c) => a - c);
  const med = sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)];
  // Spread of the daily moves: a jagged series is a spike, not a trend.
  // With fewer than 3 moves we cannot judge steadiness, so assume noisy.
  let noise = 0.5;
  if (ratios.length >= 3) {
    const m = meanOf(ratios);
    let v = 0;
    for (const r of ratios) v += (r - m) * (r - m);
    noise = Math.sqrt(v / ratios.length);
  }

  const last3 = meanOf(dv.slice(-3));
  const last = n === 0 ? 0 : dv[n - 1];
  // The three days before the last three (window indices n-6..n-4).
  const prev3 = meanOf([
    dv[Math.max(0, n - 6)] || 0,
    dv[Math.max(0, n - 5)] || 0,
    dv[Math.max(0, n - 4)] || 0,
  ]);
  const sum14 = dv.reduce((a, c) => a + c, 0);
  const maxDay = dv.length === 0 ? 0 : Math.max.apply(null, dv);
  const meanNz = nz === 0 ? 0 : sum14 / nz;
  const fav = favs / Math.max(1, visits);
  const need = Math.max(1, (100000 - visits) / 30);
  const isNew = age <= 3 ? 1 : 0;
  const logLast3 = log10(last3 + 1);

  // --- new in revision 2: six recency/shape features -----------------------
  // accel: late-window slope minus whole-window slope. A launch whose
  // growth is already decelerating (negative accel) is fading, not breaking
  // out; a game still accelerating late in the window is the opposite.
  const accel = b7 - b;
  // peak_rec: where the biggest day sits in the window, 0 = first day,
  // 1 = last day. A peak on the final day is live momentum; a peak a week
  // ago that never repeated is a spent spike.
  const peakIdx = dv.length === 0 ? 0 : dv.indexOf(maxDay);
  const peakRec = n <= 1 ? 0 : peakIdx / (n - 1);
  // last_share: the last day's share of the 14-day total. Breakouts in the
  // practice data concentrate visits at the end of the window (a game
  // already running hot on snapshot day); flat games spread them evenly.
  const lastShare = last / Math.max(1, sum14);
  // up_frac: fraction of day-to-day moves that go up. Steady climbers beat
  // sawtooth series with the same slope.
  const upFrac = ratios.length === 0 ? 0 : ratios.filter((r) => r > 0).length / ratios.length;
  // wk_ratio: log ratio of the last week's mean to the first week's mean —
  // the same drift the platform gate measures, per game.
  const wkRatio = log10((meanOf(dv.slice(7)) + 1) / (meanOf(dv.slice(0, 7)) + 1));
  // cv: coefficient of variation of the non-zero days — scale-free
  // spikiness. A huge cv with a high level is one lucky day, not a trend.
  let cv = 0;
  if (nz >= 2) {
    const mNz = meanOf(nzVal);
    let vNz = 0;
    for (const v of nzVal) vNz += (v - mNz) * (v - mNz);
    cv = Math.sqrt(vNz / nz) / Math.max(1, mNz);
  }

  return [
    logLast3, // 0 log_last3
    log10(last + 1), // 1 log_last
    b, // 2 b
    b7, // 3 b7
    med, // 4 med
    noise, // 5 noise
    fav, // 6 fav
    sess, // 7 sess
    log10(age), // 8 log_age
    nz, // 9 nz
    maxDay / Math.max(1, meanNz), // 10 spike
    log10(visits + 1), // 11 log_visits
    log10(need / (last3 + 1)), // 12 log_need_ratio
    log10((last3 + 1) / (prev3 + 1)), // 13 fade
    b * logLast3, // 14 b_x_level
    isNew, // 15 new
    isNew * log10(last + 1), // 16 new_x_last
    fav * sess, // 17 fav_x_sess
    nz <= 3 ? 1 : 0, // 18 nz_le3
    (visits - sum14) / Math.max(1, visits), // 19 old_share
    accel, // 20 accel
    peakRec, // 21 peak_rec
    lastShare, // 22 last_share
    upFrac, // 23 up_frac
    wkRatio, // 24 wk_ratio
    cv, // 25 cv
  ];
}

// Breakout probability for one eligible game.
function breakoutProb(g) {
  const f = features(g);
  let z = B0;
  for (let i = 0; i < W.length; i++) z += W[i] * ((f[i] - MU[i]) / SD[i]);
  if (f[9] <= 3) z -= NEW_PENALTY;
  if (z > 30) return 1;
  if (z < -30) return 0;
  return 1 / (1 + Math.exp(-z));
}

// Platform drift: total daily visits in the second half of the window
// divided by the first half, summed over every game in the snapshot
// (eligible or not — the whole platform sets the week type).
function platformRatio(games) {
  if (games.length === 0) return 1;
  const n = games[0].daily_visits ? games[0].daily_visits.length : 0;
  if (n < 2) return 1;
  const half = Math.floor(n / 2);
  let first = 0;
  let second = 0;
  for (const g of games) {
    const dv = Array.isArray(g.daily_visits) ? g.daily_visits : [];
    for (let i = 0; i < half && i < dv.length; i++) first += dv[i] || 0;
    for (let i = n - half; i < n && i < dv.length; i++) second += dv[i] || 0;
  }
  return first <= 0 ? 1 : second / first;
}

function main() {
  const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  let caseId = null;
  let snapshot = null;
  try {
    const files = readdirSync(inDir)
      .filter((f) => f.endsWith(".in"))
      .sort();
    if (files.length === 0) return;
    caseId = files[0].slice(0, -3);
    const raw = readFileSync(join(inDir, files[0]), "utf8");
    snapshot = JSON.parse(raw);
  } catch {
    // No readable input: nothing sensible to write.
    return;
  }

  let ranked = [];
  try {
    const games = Array.isArray(snapshot.games) ? snapshot.games : [];
    if (platformRatio(games) >= PLATFORM_GATE) {
      const scored = [];
      for (const g of games) {
        if (typeof g.id !== "string") continue;
        if (!(Number(g.visits) < 25000)) continue;
        const p = breakoutProb(g);
        if (p >= PROB_BAR) scored.push([g.id, p]);
      }
      // Highest probability first; id breaks ties so the order is fixed.
      scored.sort((a, b) => (b[1] - a[1]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      ranked = scored.slice(0, MAX_PICKS).map((s) => s[0]);
    }
  } catch {
    ranked = [];
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, caseId + ".out"), JSON.stringify({ ranked }) + "\n", "utf8");
}

main();
