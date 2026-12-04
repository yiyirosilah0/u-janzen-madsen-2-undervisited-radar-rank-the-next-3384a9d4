# Model — Undervisited Radar

## What the program does

For each eligible game (under 25,000 total visits) it estimates the probability
that the game reaches 100,000 visits within the 30 days after the snapshot, ranks
the games by that probability, and lists as many of the top ones as maximises the
expected DCG score. It outputs an empty list when the week looks like one where
nothing breaks out.

## The model, step by step

1. **Spike cleaning.** A game's 14 daily counts are cut at the first one-day
   spike: a day above 3× the median of the previous 4 days (when that median is
   positive). The spike and its decay tail are dropped, because a spike fades
   within days and says nothing about the sustainable trajectory. Pre-release
   zeros are dropped too. What remains is the observed history since release.

2. **Level and growth.** The current sustainable daily level is the mean of the
   last 3 observed days. Growth is the log-linear slope of log(daily + 1) over
   the observed days, shrunk by `obsLen / (obsLen + 2)` for short histories and
   clamped to [-0.05, 0.30] per day.

3. **Forward multiplier.** The 30-day forward visits are modelled as
   `level × 30 × M`, where `log M` is normal with mean
   `-0.25 + 12 × slope` and spread 0.8 for established games. This is the
   empirical relationship on the 12 public practice snapshots: the median
   forward multiplier rises from ~0.7 for flat games to ~2.5 at slope 0.10,
   ~4 at slope 0.15, and ~10 at slope 0.21, with a wide spread around the
   median, so a high-slope game can still break out from a low level through
   the tail of the distribution — which is why the program ranks by tail
   probability, not by median projection.

4. **Staying power.** The mean of `log M` is shifted by the favorites share
   (`log clamp(0.6 + 8 × favorites/visits, 0.6, 1.6)`) and the session length
   (`log clamp(0.7 + 0.02 × avg_session_min, 0.7, 1.5)`). In the practice data,
   among growing games the breakout rate roughly triples from the lowest to the
   highest favorites tercile, and roughly doubles from the shortest to the
   longest session tercile. Games 60 days or older with apparent growth never
   broke out in practice, so their mean is shifted down by 1.2.

5. **Young games (≤ 4 observed days).** A few days of history say almost
   nothing about a young game's latent growth: most stay flat, a few explode
   to hundreds of thousands of visits. They get a wide, low-mean distribution
   (`log M` mean -0.2, spread 1.3), so they rank below the best established
   growers but can fill the back of a viral week's list. Their slope is not
   used: with 1–4 days it is mostly launch noise.

6. **Breakout probability.** `p = P(level × 30 × M ≥ 100,000 − visits)`, from the
   lognormal distribution above. Games are ranked by `p`, ties broken by id so
   the output is deterministic.

7. **Week kind and list size.** The platform drift — all games' daily visits,
   second half of the window over the first half — marks the kind of week. In
   the practice snapshots the three nothing-weeks drift at 0.98–1.06 while every
   breakout week drifts at 1.09 or above, so below 1.07 the program outputs an
   empty list. Otherwise it picks the list length `k` (0–10) maximising the
   expected DCG score, using the candidates' probabilities and an expected
   breakout count summed over candidates with `p ≥ 0.08`. An empty list is also
   chosen when the chance that nothing breaks out beats every non-empty list.
   Quiet weeks therefore get short, high-precision lists (2–4) and viral weeks
   fuller ones (up to 10), because extra picks only help while their expected
   gain outweighs the denominator they add.

## Assumptions

- The hidden snapshots are simulated by make.fun with the same generator as
  the 12 public practice snapshots, so the fitted relationships (multiplier vs
  slope, staying-power effects, week drift) carry over. The model is deliberately
  simple and principled — a handful of fitted constants, no per-game memorised
  data — so it generalises rather than overfitting 12 cases.
- Names, creators, ids and snapshot dates carry no signal and are ignored.
- A game's forward trajectory continues the growth it showed in the snapshot,
  with noise; the lognormal spread is the model's acknowledgement that it often
  does not.

## Practice results

On the 13 public examples (scored with the kit's reference checker, bar 0.4 for
the practice snapshots and 1.0 for the brief's example) this model passes all
13: the brief's example scores 1.00 with exactly `["g114"]`; the three
nothing-weeks score 1.00 with empty lists; the nine breakout weeks score
0.47–0.87. Total DCG across the 13 cases is 9.74 out of 13.

## Honest limits

- **Simulated data, not real Roblox.** The snapshots and outcomes are
  make.fun's simulation. Nothing here was fitted to real Roblox traffic, and
  the model would need re-tuning on real data before it meant anything about
  real games.
- **Some breakouts are unpredictable by construction.** A few games are flat at
  the snapshot and only start rising afterwards; nothing in the data shows that.
  In the practice set, 21 of 68 breakouts had no visible growth at all, and
  several more were 1–4-day-old launches whose latent growth is a coin flip.
  The model accepts missing those rather than padding the list with weak picks.
- **The nothing-week call rests on a thin margin.** The drift gate at 1.07
  separates the practice nothing-weeks (≤ 1.06) from the practice breakout
  weeks (≥ 1.09) — a real signal, but the gap is small, and a hidden week
  drifting just above or below the line will be called wrong.
- **Young games are lottery tickets.** The model ranks them by their small but
  real explosion chance; most of them will not break out.
- **The forward multiplier's tail is fat.** Even the best-ranked picks are
  usually below 50% probability, so individual picks will often be wrong; the
  model is built to maximise the expected score across a week, not to be right
  on any single game.
