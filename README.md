# Undervisited Radar

A program for make.fun's **“Undervisited Radar: Rank the Next Roblox Breakout”**
bounty ($500 in USDC): given one snapshot of Roblox game records, it ranks the
eligible games (under 25,000 total visits) most likely to pass 100,000 visits
within the following 30 days, and writes at most 10 ids.

## How it works

`main.ts` (Node.js 22, pure stdlib, no network) scores every eligible game with
a small logistic model fitted on the 12 public practice snapshots (2,325
eligible games, 68 breakouts). The score blends:

- **Level** — recent daily visits (`last-3-days` and last-day averages) against
  the ~3,300 visits/day the 30-day window requires to reach 100k.
- **Trend** — log-linear growth slope over the 14-day window and over the last
  week, plus the median day-to-day move; a jagged series (high spread of daily
  moves) is treated as a spike, not a trend.
- **Recency and shape (revision 2)** — acceleration (late slope minus
  whole-window slope), where the biggest day sits in the window, the last
  day's share of the 14-day total, the fraction of day-to-day moves that go
  up, the per-game week-over-week log ratio, and the coefficient of variation
  of the non-zero days. The last-day share is the strongest of these: games
  already running hot on snapshot day are the ones that break out.
- **Staying power** — favorites share and average session length.
- **Headroom** — how far the game's current daily level is from the daily rate
  it still needs, and how much of its visits predate the window.
- **History** — games with 3 or fewer days of history are penalised hard: in
  the practice data fresh launches crowded the top of naive rankings while
  usually fizzling out.

A second, separate signal is the **platform drift**: total daily visits across
all games in the snapshot, second half of the window vs first half. In the
practice no-breakout weeks that ratio stayed at 0.98–1.06, while every week
with breakouts was at 1.09 or above — so below 1.075 the program answers with
an empty list (an empty list scores 1 on a no-breakout week; any pick scores 0).

Only games whose breakout probability clears 0.18 are listed, up to 10,
highest first. The program is deterministic: same input bytes, same output
bytes, every run.

## Practice results (official checker)

| case | kind | score | bar 0.4 |
|------|------|-------|---------|
| ex1  | example | 1.00 | pass |
| p01  | quiet | 0.23 | – |
| p02  | quiet | 0.70 | pass |
| p03  | quiet | 0.77 | pass |
| p04  | normal | 0.41 | pass |
| p05  | normal | 0.64 | pass |
| p06  | normal | 0.53 | pass |
| p07  | viral | 0.63 | pass |
| p08  | viral | 0.93 | pass |
| p09  | viral | 0.74 | pass |
| p10  | no breakout | 1.00 | pass |
| p11  | no breakout | 1.00 | pass |
| p12  | no breakout | 1.00 | pass |

Mean 0.715 in-sample on the 12 practice cases (the model was fitted on
these cases; the honest leave-one-case-out estimate is 0.687 mean, 11/12
passing 0.4, up from 0.649 / 9-of-12 in revision 1). See `STUDY.md`
for the full study: what was learned, which candidates were tried, and why
this model was chosen. Determinism verified: two runs per case produce
byte-identical output; each case runs in well under 0.5 s.

## Run it locally

```sh
# one case: put <id>.in in a folder, point the env vars at it
mkdir -p /tmp/in /tmp/out
cp <kit>/examples/input/p01.in /tmp/in/
MAKEFUN_INPUT_DIR=/tmp/in MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
cat /tmp/out/p01.out

# all 13 public examples, scored with the official checker
bash test/run-local.sh <path-to-kit>
```

The entry point reads a single `<id>.in` file from `MAKEFUN_INPUT_DIR`
(default `/input`) and writes `<id>.out` to `MAKEFUN_OUTPUT_DIR`
(default `/output`), as the competition harness requires.

## License

MIT — see `LICENSE`.
