// Undervisited Radar — tail-probability breakout ranker.
//
// Reads one snapshot of Roblox games and writes a ranked shortlist of at
// most 10 game ids: the games under 25,000 total visits it expects to pass
// 100,000 visits within the 30 days after the snapshot, likeliest first.
//
// Input:  /input/<id>.in  (or $MAKEFUN_INPUT_DIR/<id>.in)
// Output: /output/<id>.out (or $MAKEFUN_OUTPUT_DIR/<id>.out) as
//         {"ranked": ["g123", ...]} — an empty list is a valid answer.
//
// The model (see MODEL.md): spike-clean each game's daily history, take the
// level as the mean of the last 3 observed days, fit a shrunk log-linear
// growth slope, model forward visits as level * 30 * M with log M normal,
// and rank by the tail probability P(forward >= 100,000 - visits). The
// list length maximises expected DCG. A week whose platform drift is below
// 1.07 gets an empty list.
//
// Node 22, standard library only. Deterministic: no randomness, no clock,
// fixed tie-breaks, so two runs on the same input are byte-identical.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

type Game = {
  id: string;
  name: string;
  creator: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
};

const ELIGIBLE_MAX = 25000;
const BREAKOUT_AT = 100000;
const MAX_PICKS = 10;
const DRIFT_CUTOFF = 1.07;
const FORWARD_DAYS = 30;
const LOG_SPREAD = 0.8;
const LOG_BASE = -0.25;
const SLOPE_GAIN = 12;
const SLOPE_MIN = -0.05;
const SLOPE_MAX = 0.3;
const OLD_AGE_DAYS = 60;
const OLD_AGE_SHIFT = -1.2;
const YOUNG_DAYS = 4;
const YOUNG_PENALTY = 1.0;
const YOUNG_SPREAD = 1.2;

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Error function, Abramowitz & Stegun 7.1.26 (|eps| < 1.5e-7).
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return sign * (1 - poly * Math.exp(-ax * ax));
}

function normalCdf(x: number): number {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

// Cut a daily history at the first day that spikes to more than 3x the
// median of the previous 4 days (a one-day viral spike that fades). The
// previous 4 days must all be positive: a launch ramping up from zeroes
// has a tiny median and would otherwise be mistaken for a spike.
function cleanHistory(daily: number[]): number[] {
  for (let i = 4; i < daily.length; i++) {
    const prev = daily.slice(i - 4, i);
    if (!prev.every((v) => v > 0)) continue;
    const med = median(prev);
    if (daily[i] > 3 * med) return daily.slice(0, i);
  }
  return daily;
}

// Log-linear slope of daily visits over the positive days of a history.
// Short histories are shrunk toward zero; the result is clamped.
function fitSlope(history: number[]): { slope: number; positive: number } {
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i < history.length; i++) {
    if (history[i] > 0) points.push({ x: i, y: Math.log(history[i]) });
  }
  if (points.length < 2) return { slope: 0, positive: points.length };
  const n = points.length;
  const meanX = points.reduce((s, p) => s + p.x, 0) / n;
  const meanY = points.reduce((s, p) => s + p.y, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.x - meanX) * (p.y - meanY);
    den += (p.x - meanX) * (p.x - meanX);
  }
  const raw = den > 0 ? num / den : 0;
  const shrunk = raw * (n / (n + 3));
  return { slope: clamp(shrunk, SLOPE_MIN, SLOPE_MAX), positive: n };
}

// Tail probability that a game breaks out within the next 30 days.
function breakoutProbability(game: Game): number {
  const history = cleanHistory(game.daily_visits);
  const tail = history.slice(-3);
  const level =
    tail.length > 0 ? tail.reduce((s, v) => s + v, 0) / tail.length : 0;
  if (level <= 0) return 0;
  const need = BREAKOUT_AT - game.visits;
  if (need <= 0) return 0;

  const { slope, positive } = fitSlope(history);
  const favShare = game.favorites / Math.max(1, game.visits);
  const favShift = clamp(4 * (favShare - 0.05), -0.4, 0.4);
  const sessionShift = clamp(0.04 * (game.avg_session_min - 13), -0.2, 0.2);
  const ageShift = game.days_since_release >= OLD_AGE_DAYS ? OLD_AGE_SHIFT : 0;
  let mu: number;
  let sigma: number;
  if (positive <= YOUNG_DAYS) {
    // A game with only a few days of history is wide open: its slope is
    // real signal (a launch ramping hard), but the mean is pulled down
    // and the spread widened, so it can surface in the list without
    // ever leading it on four days of evidence alone.
    mu = LOG_BASE + SLOPE_GAIN * slope + favShift + sessionShift + ageShift - YOUNG_PENALTY;
    sigma = YOUNG_SPREAD;
  } else {
    mu = LOG_BASE + SLOPE_GAIN * slope + favShift + sessionShift + ageShift;
    sigma = LOG_SPREAD;
  }
  const base = level * FORWARD_DAYS;
  const z = (Math.log(need / base) - mu) / sigma;
  const p = 1 - normalCdf(z);
  return clamp(p, 0, 1);
}

// Platform drift: total daily visits of the last 7 days over the 7 before
// them (last 3 over the 3 before for shorter histories). A week where the
// whole platform is flat or falling rarely produces a breakout.
function platformDrift(games: Game[]): number {
  const n = games.length > 0 ? games[0].daily_visits.length : 0;
  if (n === 0) return 1;
  const half = Math.floor(n / 2);
  let recent = 0;
  let prior = 0;
  for (const g of games) {
    const d = g.daily_visits;
    for (let i = n - half; i < n; i++) recent += d[i] || 0;
    for (let i = n - 2 * half; i < n - half; i++) prior += d[i] || 0;
  }
  if (prior <= 0) return recent > 0 ? Number.POSITIVE_INFINITY : 1;
  return recent / prior;
}

// DCG weight of rank r (1-based): 1 / log2(r + 1).
function dcgWeight(rank: number): number {
  return 1 / Math.log2(rank + 1);
}

// Choose the list length (0..10) that maximises expected DCG. The expected
// numerator is the sum of each pick's breakout probability times its DCG
// weight; the denominator grows with max(list length, expected breakouts),
// so a low-probability pick only earns its place when it lifts the score.
// Sum of DCG weights for ranks 1..m.
function dcgPrefix(m: number): number {
  let s = 0;
  for (let r = 1; r <= m; r++) s += dcgWeight(r);
  return s;
}

function chooseLength(ranked: { id: string; p: number }[]): number {
  const expectedBreakouts = ranked.reduce((s, r) => s + r.p, 0);
  const bInt = Math.max(0, Math.round(expectedBreakouts));
  let bestK = 0;
  let bestScore = 0;
  let gain = 0;
  for (let k = 1; k <= Math.min(MAX_PICKS, ranked.length); k++) {
    gain += ranked[k - 1].p * dcgWeight(k);
    const d = dcgPrefix(Math.max(k, bInt));
    const score = d > 0 ? gain / d : 0;
    if (score > bestScore + 1e-12) {
      bestScore = score;
      bestK = k;
    }
  }
  return bestK;
}

function rankGames(games: Game[]): string[] {
  if (platformDrift(games) < DRIFT_CUTOFF) return [];
  const scored = games
    .filter((g) => g.visits < ELIGIBLE_MAX)
    .map((g) => {
      const history = cleanHistory(g.daily_visits);
      const tail = history.slice(-3);
      const level =
        tail.length > 0 ? tail.reduce((s, v) => s + v, 0) / tail.length : 0;
      return { id: g.id, p: breakoutProbability(g), level };
    })
    .filter((s) => s.p > 0)
    .sort((a, b) => {
      if (b.p !== a.p) return b.p - a.p;
      if (b.level !== a.level) return b.level - a.level;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  const k = chooseLength(scored);
  return scored.slice(0, k).map((s) => s.id);
}

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const files = readdirSync(inputDir)
    .filter((f) => f.endsWith(".in"))
    .sort();
  if (files.length === 0) {
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(join(outputDir, "answer.out"), `{"ranked":[]}\n`);
    return;
  }
  const inFile = files[0];
  const snapshot = JSON.parse(readFileSync(join(inputDir, inFile), "utf-8"));
  const games: Game[] = snapshot.games || [];
  const ranked = rankGames(games);
  const outFile = inFile.replace(/\.in$/, ".out");
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(outputDir, outFile), `${JSON.stringify({ ranked })}\n`);
}

main();
