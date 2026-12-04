# Undervisited Radar

[![make.fun · u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/yiyirosilah0/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/yiyirosilah0/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

An offline program that ranks the next Roblox breakout: given a snapshot
of games under 25,000 total visits, it picks the up-to-10 games likeliest
to pass 100,000 visits within the 30 days after the snapshot, likeliest
first — or an empty list when the week looks like a nothing-week.

How it works: spike-clean each game's daily history, take the level as
the mean of the last 3 days, fit a shrunk log-linear growth slope, model
forward visits as `level × 30 × M` with log-normal `M`, and rank by the
tail probability of reaching 100,000. List length maximises expected
DCG. See [MODEL.md](MODEL.md) for the full model, its parameters, and
its honest limits.

## Run

```sh
node main.ts
```

Reads `/input/<id>.in`, writes `/output/<id>.out` as
`{"ranked": ["g123", ...]}`. With the kit's process driver, set
`MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` instead. Node 22,
standard library only, deterministic.

## Grade locally

```sh
node cli/makefun.mjs grade-local --kit <kit-dir> --bot . --driver process
```

Grades the entry on the 13 public examples (ex1 plus p01–p12) as the
server's dev grade does. 13/13 passing is 100/100 points.

Built for the [make.fun bounty](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4).
