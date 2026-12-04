# Undervisited Radar — model

An offline ranker that predicts which Roblox games under 25,000 total
visits will pass 100,000 visits within the 30 days after a snapshot. It
reads one snapshot (`{"snapshot_date", "games": [...]}`) and writes
`{"ranked": [...]}` — at most 10 game ids, likeliest first, or an empty
list when the week looks like a nothing-week.

## Pipeline

1. **Platform drift (nothing-week call).** Total daily visits of the last
   7 days over the 7 before them (last 3 over the 3 before for shorter
   histories). When drift is below 1.07 the whole platform is flat or
   falling and the program answers an empty list. On the 12 public
   practice snapshots this separates the three nothing-weeks (drift
   0.98–1.06) from every breakout week (drift 1.09–1.70).
2. **Spike-cleaning.** A game's history is cut at the first day whose
   visits exceed 3× the median of the previous 4 days — a one-day viral
   spike that fades within days. The previous 4 days must all be
   positive: a launch ramping up from zeroes has a tiny median and
   would otherwise be mistaken for a spike.
3. **Level.** Mean of the last 3 observed (cleaned) days.
4. **Growth slope.** Log-linear regression of log daily visits on day
   index over the positive days, shrunk by `n / (n + 3)` for short
   histories, clamped to [-0.05, 0.30].
5. **Forward model.** Forward visits over 30 days are modelled as
   `level × 30 × M`, with `log M` normal:
   - mean `-0.25 + 12 × slope`, spread 0.8, for games with more than 4
     observed days;
   - shifted by favorites share (`4 × (share − 0.05)`, clamped to
     ±0.4) and by session length (`0.04 × (avg_session_min − 13)`,
     clamped to ±0.2);
   - minus 1.2 for games 60 days old or older (old games almost never
     break out: in the practice data breakouts average ~20 days old,
     the rest ~100);
   - young games (4 or fewer observed days) keep the slope-based mean
     but take a further −1.0 penalty and a wider spread of 1.2: a
     launch ramping hard carries real slope signal, but four days of
     evidence must not let it lead the list on its own.
6. **Ranking.** Each eligible game is scored by the tail probability
   `P(forward ≥ 100,000 − visits)`, ranked highest first (ties: higher
   level, then lower id).
7. **List length.** The length 0–10 that maximises expected DCG: the
   expected numerator is the sum of each pick's probability times its
   DCG weight `1 / log2(rank + 1)`; the denominator grows with
   `max(list length, expected breakouts)`, so a low-probability pick
   only earns its place when it lifts the expected score.

## What the data says

On the 12 public practice snapshots, breakouts average a last-3-day
level of ~500–1,200 daily visits (the rest ~250–330), a favorites share
of ~0.07 (the rest ~0.05), sessions of ~17 minutes (the rest ~13–14),
and an age of ~15–36 days (the rest ~80–120). The model is built
around exactly those gaps: level and slope carry the forecast, age
carries the strongest penalty, favorites and session length nudge it.

## Limits (honest)

- The hidden snapshots are simulated by make.fun, not recorded from
  Roblox, and the simulation's exact parameters are unknown; the model
  is calibrated only on the 12 public practice weeks.
- A few games are flat at the snapshot and start rising only inside
  the 30 days after it — nothing in the snapshot shows that, and no
  program can catch them.
- The drift cutoff (1.07) and the shift sizes were tuned on the public
  weeks; a hidden week near the boundary can be called wrong either
  way, and a wrong nothing-week call costs the whole test. For the
  record, platform drift (last 7 days over the 7 before) on the public
  weeks is: p01 1.12, p02 1.21, p03 1.20, p04 1.21, p05 1.37, p06 1.09,
  p07 1.30, p08 1.70, p09 1.58 (all breakout weeks), p10 0.98, p11 1.03,
  p12 1.06 (all nothing weeks). The 1.07 line sits in the gap between
  1.06 and 1.09 — the thinnest margin is p06 at 1.09.
- Names, creators, ids and snapshot dates carry no signal and are
  ignored; the program never uses them.
- The program is deterministic and uses only the Node standard library.

## Running it

```sh
node main.ts            # reads /input/<id>.in, writes /output/<id>.out
# or, with the kit's process driver:
MAKEFUN_INPUT_DIR=<dir> MAKEFUN_OUTPUT_DIR=<dir> node main.ts
```

`main.ts` runs on Node 22.18 or later as written (type stripping); the
grader runs Node 22.23.4. Each case runs in well under the 2-second cap.
