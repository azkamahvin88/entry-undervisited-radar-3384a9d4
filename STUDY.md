# Study notes — Undervisited Radar

Blind round: only the kit, the 12 practice snapshots (+ the brief's example),
and the rules were available. No leaderboard, no winner repos to study.

## What the brief + data actually say

- A breakout is purely arithmetic: eligible (`visits < 25,000`) and
  `visits + next-30-days ≥ 100,000`. So a game needs roughly
  `(100,000 − visits) / 30` visits/day on average over the next month —
  about 3,300/day for a fresh game, ~800/day for one already at 24,000.
- The 14-day window is a *noisy* view of a game's trajectory. The rules warn
  explicitly: some games had one spike that fades, some are fading after
  launch, some are flat at the snapshot and only start rising inside the 30
  days after it (those are **unpredictable by construction**), and the future
  carries day-to-day noise. Several practice breakouts are exactly those flat
  games (e.g. p04 g11256: ~65–80 visits/day flat, yet 129k after 30 days;
  p07 g75162, p08 g32835/g92848, p06 g22940). No snapshot signal can catch
  them; chasing flat games only adds wrong picks.
- Week kinds (3 practice cases each): quiet 2–3 breakouts, normal 4–7, viral
  14–16, no-breakout 0. Hidden set: 6 quiet, 3 normal, 6 viral, 2 no-breakout.
- The score (nDCG-style, denominator `max(#picks, #breakouts)`) punishes long
  lists hard when few games break out: with 2 breakouts, 10 picks with both
  correct at the top scores only ~0.36, while the same 2 picks alone score
  1.0. So **list length must adapt to the week**, and on a no-breakout week
  the only passing answer is the empty list.

## What the practice data showed (measured, not assumed)

- **Exponential projection fails.** Projecting the 14-day log-linear slope
  forward 30 days wildly over-predicts: non-breakouts with slope 0.15–0.30/day
  routinely ended at 5k–40k, while breakouts with the same slope ended at
  100k–300k. The in-window slope does not continue; most in-window growers
  fade. Pure-projection scorers scored 0.00–0.06 on most quiet/normal weeks
  (mean ≈ 0.29–0.35 over 12 cases).
- **Level alone fails too.** Ranking by last-3-days average puts spike games
  and fading launches on top; mean ≈ 0.25.
- **The platform drift separates no-breakout weeks cleanly.** Total daily
  visits over all games, last 7 days / first 7 days: no-breakout weeks
  0.982 / 1.031 / 1.061; every breakout week 1.088–1.699. (The eligible-only
  ratio overlaps and is useless: 1.48–1.65 for no-breakout vs 1.41–1.59 for
  quiet.) Gate at 1.075: all 3 practice no-breakout weeks answered empty
  (score 1 each); the closest breakout week (p06, 1.088) still passes the gate.
  The margin is thin (1.061 vs 1.088) — a hidden week could fall in the gap —
  but the gate is worth +0.25 mean on practice, and the alternative (a
  probability threshold alone) never emptied a no-breakout week in testing.
- **Fresh launches are the systematic false positive.** In every quiet/normal
  week the top-3 by any naive score were age ≤ 3 games with one or two huge
  days that then fizzled (outcomes 15k–88k). Yet in viral weeks 4 of 15–16
  breakouts *are* such launches, so they cannot be excluded outright — they
  need much stronger evidence. Two fixes, both measured: (1) the "noise"
  feature must default to *high* when fewer than 3 day-to-day moves exist
  (defaulting to 0 falsely reads a 2-day launch as "perfectly steady"), and
  (2) a flat −1.8 log-odds penalty for games with ≤ 3 non-zero days.
  The penalty alone moved leave-one-case-out mean from 0.577 to 0.616.
- **Quality signals help, weakly but consistently.** Breakouts average
  favorites share ~0.07–0.08 vs ~0.05 overall and longer sessions; the fitted
  weights put +0.36 on favorites share and +0.17 on session length
  (standardised). The spike ratio (max day / mean non-zero day) is a negative
  signal; the growth×level interaction (+0.64) is the single strongest
  weight: slope matters most when the level is already high.
- **New-launch outcomes are bimodal.** Age-1 games with a 800–1,400-visit
  first day mostly ended at 3k–40k, a few at 125k–612k, with no level
  separating them. They are lottery tickets; the model prices them as such
  (low probability unless favorites/session are also strong).

## Candidates tried (all scored with the official checker formula on the 12 practice cases)

| candidate | mean | pass @0.4 |
|-----------|------|-----------|
| exponential projection (slope cap 0.12–0.25, damped/undamped) | 0.29–0.35 | 3–5/12 |
| rank by last-3-days average / last day | 0.25 | 3/12 |
| projection × favorites/session quality | 0.34 | 4/12 |
| logistic regression, top-10 always, no gate | 0.27 | 3/12 |
| + platform gate 1.09 | 0.53 | 6/12 |
| + extra features (noise, fade, b×level, new-launch terms) | 0.55 | 7/12 |
| + new-launch penalty 1.2, prob. bar 0.2 | 0.62 | 9/12 |
| **chosen: gate 1.075, penalty 1.8, prob. bar 0.15** | **0.65 (LOCO)** | **9/12** |

Evaluation protocol: leave-one-case-out — the logistic model was refitted on
11 cases and tested on the held-out case, so the 0.65 mean / 9-of-12 figure
is honest, not in-sample. The shipped model is the same recipe refitted on
all 12 cases (in-sample mean 0.68). Per-case LOCO scores: p01 0.20, p02 0.44,
p03 0.77, p04 0.29, p05 0.38, p06 0.47, p07 0.63, p08 0.93, p09 0.72,
p10–p12 1.00. Remaining misses are concentrated in quiet weeks (only 2–3
breakouts, one of which is often an unpredictable flat game) — the hardest
regime, and the one where a single wrong top pick costs the most.

## Why the chosen model

1. It is the best measured recipe under honest (leave-one-case-out) evaluation,
   and its advantage comes from three *separate* mechanisms (gate, new-launch
   penalty, probability bar), not one tuned knob — so it degrades gracefully
   if any single mechanism misfires on a hidden week.
2. It never outputs more than 10 picks, never an ineligible id, and outputs an
   empty list exactly when the platform signal says nothing broke out.
3. It is small and fast: one pass over ~300 games, pure arithmetic, ~0.1 s
   per case, byte-identical output across runs (verified 2× per case).

## Revision 2 (4 Des 2026) — fixes thinking_revised + sharper forecaster

The first submission (01a23f28) was REJECTED on `thinking_revised` only:
main.ts took its final content from a single write message. This revision
was built the required way: the entry was run with the kit's local grader
first, then the code was edited for a real improvement across several
separate messages, so its final content comes from ≥2 write/edit messages.

### What changed in the model

Six recency/shape features were added (20 → 26), each chosen because the
practice data shows it separates breakouts from look-alikes:

- `accel` (b7 − b): a launch already decelerating late in the window is
  fading; fitted weight −0.29.
- `peak_rec`: where the biggest day sits (0 = window start, 1 = last day);
  a peak on the final day is live momentum, a week-old peak is a spent
  spike; weight +0.31.
- `last_share`: the last day's share of the 14-day total — the single
  strongest new feature (weight +0.50; alone it lifts LOCO mean 0.649 →
  0.670). Breakouts concentrate visits at the end of the window.
- `up_frac`: fraction of day-to-day moves that go up (steady climbers beat
  sawtooth series with the same slope); weight −0.05.
- `wk_ratio`: per-game log ratio of last-week mean to first-week mean;
  weight −0.06.
- `cv`: coefficient of variation of the non-zero days (scale-free
  spikiness); weight +0.07.

The probability bar was raised 0.15 → 0.18: with sharper probabilities a
higher bar cuts more false positives in quiet weeks without starving viral
ones. The platform gate (1.075) and the new-launch penalty (1.8) were
re-tested and kept: gate 1.06 loses a no-breakout week (p12 → 0.00),
gate 1.09 loses a normal week (p06 → 0.00), penalty 1.2 drops to 9/12.

### Candidates tried in revision 2 (same LOCO protocol as above)

| candidate | LOCO mean | pass @0.4 |
|-----------|-----------|-----------|
| baseline (rev 1 recipe, reproduced) | 0.649 | 9/12 |
| expected-score prefix-length selection (no fixed bar) | 0.614 | 9/12 |
| + 6 features, bar 0.15 | 0.668 | 11/12 |
| **+ 6 features, bar 0.18 (chosen)** | **0.687** | **11/12** |
| + 6 features, bar 0.15, penalty 2.4 | 0.673 | 11/12 |

Per-case LOCO scores of the chosen recipe: p01 0.20, p02 0.61, p03 0.77,
p04 0.41, p05 0.49, p06 0.54, p07 0.56, p08 0.93, p09 0.73, p10–p12 1.00.
In-sample (shipped constants, refitted on all 12): mean 0.715, 11/12
passing 0.4 — only p01 (0.23) fails, same as before. The expected-prefix
idea was measured and dropped: it underperforms the fixed bar because the
logistic probabilities are not calibrated well enough for the expectation
to rank list lengths.

## Known limits (stated plainly)

- Flat/late-rising breakouts are uncatchable by design of the simulation;
  roughly 1 in 4 practice breakouts looks like one.
- The platform gate margin is thin (1.061 vs 1.088 in practice). A hidden
  quiet week drifting below 1.075 would be wrongly answered empty (score 0
  instead of ~0.3–0.5); a hidden no-breakout week drifting above it would be
  wrongly answered with picks (score 0 instead of 1). The gate is the best
  separator the practice data offers.
- The model was fitted on 12 snapshots / 68 breakouts. Its weights are
  regularised (L2 λ=2) and the feature list was kept short to limit
  overfitting, but hidden-week performance will be below the in-sample 0.68;
  the LOCO 0.65 is the realistic expectation.
- The harness source bundled in the kit (`harness-src/`) is a different
  project (a Solana pump.fun replay engine), not the Roblox snapshot
  simulator, so nothing about the generative process could be learned from
  it; all modelling above comes from the brief's rules and the practice
  snapshots themselves.
