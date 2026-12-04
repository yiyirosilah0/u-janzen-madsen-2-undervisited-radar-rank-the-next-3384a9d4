# Undervisited Radar

[![make.fun · u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/yiyirosilah0/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/yiyirosilah0/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

A program that reads one snapshot of Roblox game records and ranks the games
under 25,000 total visits most likely to pass 100,000 visits within the
following 30 days.

## How it works

For each eligible game it estimates a breakout probability from the game's
14 daily visit counts, distinguishing sustained growth from one-day spikes
(spikes and their decay tails are cut out before any measurement), projecting
30 days forward against the gap to 100,000 visits, and weighting the projection
by staying power — the share of visits that became favorites and the average
session length. Young games with only a few days of history are treated as
lottery tickets: most stay flat, a few explode. The week's kind is read off the
whole platform's drift, so a week where nothing is likely to break out gets an
empty list. The list length (0–10) is chosen to maximise the expected DCG
score. See [MODEL.md](MODEL.md) for the full model, its calibration, and its
honest limits.

## Running it

Requires Node.js 22 (standard library only, no dependencies, no network).

```sh
# As the grader runs it: reads /input/<id>.in, writes /output/<id>.out
node main.ts

# Local testing with explicit paths:
node main.ts examples/input/p01.in /tmp/p01.out
```

Runtime is well under a second per snapshot; output is deterministic (the same
input always produces the same bytes). The entrypoint is `main.ts` at the
repository root; there are no dependencies to install.

## License

MIT — see [LICENSE](LICENSE).

## Data note

The snapshots this entry is graded on are **simulated by make.fun, not real
Roblox data**. The model was fitted on the 12 public practice snapshots in the
competition kit and is tuned to that simulation. It should not be read as a
claim about real Roblox games. On the 13 public examples it passes all 13
(brief example 1.00, nothing-weeks 1.00 with empty lists, breakout weeks
0.47–0.87 at a 0.4 bar).
