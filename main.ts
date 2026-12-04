// Undervisited Radar: rank the eligible games most likely to pass 100,000 visits
// within 30 days of the snapshot. See MODEL.md for the model and its limits.
//
// Usage (as the grader runs it): reads the single snapshot from /input/<id>.in
// and writes {"ranked": [...]} to /output/<id>.out. The process driver's
// stand-in mounts are honoured through MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR.
// For local testing it also accepts explicit paths:
// node main.ts <input.json> <output.json>.
// Node 22, standard library only, no network, no randomness, deterministic.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

// --- Model constants (fitted on the 12 public practice snapshots; see MODEL.md) ---
const JUMP_RATIO = 3; // a day above this multiple of the median of the previous 4 days is a spike: cut the series there
const SHRINK_K = 2; // slope shrinkage for short histories: obsLen / (obsLen + SHRINK_K)
const SLOPE_MIN = -0.05;
const SLOPE_MAX = 0.3;
const MU0 = -0.25; // log-multiplier intercept for established games
const MU_SLOPE = 12; // log-multiplier gained per unit of log-slope
const SD = 0.8; // log-multiplier spread for established games
const YOUNG_LEN = 4; // games with this many observed days or fewer get the lottery treatment
const YOUNG_MU = -0.2; // log-multiplier mean for young games
const YOUNG_SD = 1.3; // ...spread (fat tail: a few young games explode, most stay flat)
const AGE_OLD = 60; // games this old or older with apparent growth never broke out in practice
const AGE_OLD_SHIFT = -1.2;
const DRIFT_EMPTY = 1.07; // platform drift below this marks a week where nothing breaks out
const ET_FLOOR = 0.08; // only candidates with p at or above this count toward expected breakouts
const DAYS = 30;
const TARGET = 100000;
const ELIGIBLE_MAX = 25000;
const MAX_PICKS = 10;

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Log-linear slope of a series (log visits per day).
function logSlope(arr) {
  if (arr.length < 2) return 0;
  const ys = arr.map((v) => Math.log(v + 1));
  const mx = (arr.length - 1) / 2;
  const my = mean(ys);
  let num = 0;
  let den = 0;
  for (let i = 0; i < arr.length; i++) {
    num += (i - mx) * (ys[i] - my);
    den += (i - mx) * (i - mx);
  }
  return den ? num / den : 0;
}

// Observed days since release, cut at the first one-day spike (a jump over
// JUMP_RATIO times the median of the previous 4 days, when that median is
// positive). Pre-release zeros are dropped; a spike's decay tail is dropped
// with it, so the level and slope describe the sustainable trajectory only.
function observedDays(daily) {
  let cut = daily.length;
  for (let i = 4; i < daily.length; i++) {
    const m = median(daily.slice(i - 4, i));
    if (m > 0 && daily[i] > JUMP_RATIO * m) {
      cut = i;
      break;
    }
  }
  const used = daily.slice(0, cut);
  const first = used.findIndex((v) => v > 0);
  return first < 0 ? [] : used.slice(first);
}

// Standard normal CDF (Abramowitz-Stegun 7.1.26). Deterministic.
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p =
    d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

// DCG weights: a correct pick at rank i (0-based) earns 1 / log2(i + 2).
const WEIGHTS = Array.from({ length: MAX_PICKS }, (_, i) => 1 / Math.log2(i + 2));
const ideal = (n) => {
  let s = 0;
  for (let i = 0; i < n; i++) s += WEIGHTS[i];
  return s;
};

// Platform drift: the whole platform's daily visits, second half of the window
// over the first half. Viral weeks drift up, normal weeks are flat, quiet weeks
// drift down, and weeks where nothing breaks out are slower and weaker still.
function platformDrift(games) {
  const first = games.find((g) => Array.isArray(g.daily_visits) && g.daily_visits.length > 1);
  const n = first ? first.daily_visits.length : 14;
  const half = Math.floor(n / 2);
  if (half < 1) return 1;
  const totals = new Array(n).fill(0);
  for (const g of games) {
    if (!Array.isArray(g.daily_visits)) continue;
    for (let i = 0; i < g.daily_visits.length && i < n; i++) totals[i] += g.daily_visits[i] || 0;
  }
  const before = mean(totals.slice(0, half));
  if (before <= 0) return 1;
  return mean(totals.slice(half)) / before;
}

// Breakout probability for one eligible game: P(forward visits over the next
// 30 days >= the gap to 100,000), under a lognormal forward multiplier whose
// mean depends on the game's sustained growth and staying power.
function breakoutProbability(game) {
  const daily = Array.isArray(game.daily_visits) ? game.daily_visits : [];
  const obs = observedDays(daily);
  if (obs.length === 0) return null;
  const level = mean(obs.slice(-3)); // current sustainable daily visits
  if (!(level > 0)) return null;
  const visits = Number(game.visits) || 0;
  const favorites = Number(game.favorites) || 0;
  const session = Number(game.avg_session_min) || 0;
  const age = Number(game.days_since_release) || 0;
  const favShare = favorites / Math.max(1, visits);
  // Staying power, noisily visible in the favorites share and session length.
  const logStay =
    Math.log(clamp(0.6 + 8 * favShare, 0.6, 1.6)) +
    Math.log(clamp(0.7 + 0.02 * session, 0.7, 1.5));
  let mu;
  let sd;
  if (obs.length <= YOUNG_LEN) {
    // A few days of history say almost nothing about a young game's latent
    // growth: most stay flat, a few explode. Wide, low-mean distribution.
    mu = YOUNG_MU + logStay;
    sd = YOUNG_SD;
  } else {
    let slope = logSlope(obs);
    slope *= obs.length / (obs.length + SHRINK_K); // shrink short histories
    slope = clamp(slope, SLOPE_MIN, SLOPE_MAX);
    mu = MU0 + MU_SLOPE * slope + logStay;
    if (age >= AGE_OLD) mu += AGE_OLD_SHIFT;
    sd = SD;
  }
  const gap = TARGET - visits;
  const z = (Math.log(gap) - Math.log(level * DAYS) - mu) / sd;
  return 1 - normCdf(z);
}

// Choose how many of the ranked candidates to list, maximising the expected
// DCG score: a longer list only helps while the extra picks' expected gain
// outweighs the denominator they add. An empty list is chosen when the
// chance that nothing breaks out beats every non-empty list.
function chooseList(cands) {
  const expected = cands.filter((c) => c.p >= ET_FLOOR).reduce((s, c) => s + c.p, 0);
  let pNone = 1;
  for (const c of cands) pNone *= 1 - c.p;
  let bestK = 0;
  let bestE = pNone;
  for (let k = 1; k <= MAX_PICKS; k++) {
    let gain = 0;
    for (let i = 0; i < k && i < cands.length; i++) gain += cands[i].p * WEIGHTS[i];
    const denom = ideal(Math.max(k, Math.min(Math.round(expected), MAX_PICKS)));
    const e = gain / denom;
    if (e > bestE) {
      bestE = e;
      bestK = k;
    }
  }
  return cands.slice(0, bestK).map((c) => c.id);
}

function rank(games) {
  if (platformDrift(games) < DRIFT_EMPTY) return []; // a nothing week
  const cands = [];
  for (const game of games) {
    const visits = Number(game.visits);
    if (!(visits < ELIGIBLE_MAX)) continue;
    const p = breakoutProbability(game);
    if (p === null || !(p > 0)) continue;
    cands.push({ id: String(game.id), p });
  }
  // Highest probability first; id breaks ties so the output is deterministic.
  cands.sort((a, b) => (b.p - a.p) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return chooseList(cands);
}

function resolvePaths() {
  // The server mounts the case at /input/<id>.in and expects /output/<id>.out.
  // Local grading with the process driver instead hands the entry the same
  // directories through MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR, so honour
  // those first and fall back to the real mount points.
  const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  if (process.argv[2]) {
    const input = process.argv[2];
    const output = process.argv[3] || join(outputDir, basename(input).replace(/\.in$/, '') + '.out');
    return [input, output];
  }
  const files = existsSync(inputDir) ? readdirSync(inputDir).filter((f) => f.endsWith('.in')).sort() : [];
  if (files.length === 0) throw new Error('no .in file found in ' + inputDir);
  const id = basename(files[0]).replace(/\.in$/, '');
  return [join(inputDir, files[0]), join(outputDir, id + '.out')];
}

function main() {
  const [inputPath, outputPath] = resolvePaths();
  const snap = JSON.parse(readFileSync(inputPath, 'utf8'));
  const games = snap && Array.isArray(snap.games) ? snap.games : [];
  const ranked = rank(games);
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, JSON.stringify({ ranked }) + '\n', 'utf8');
}

main();
