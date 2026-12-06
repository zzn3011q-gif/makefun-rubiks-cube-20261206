# makefun-rubiks-cube-20261206

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/zzn3011q-gif/makefun-rubiks-cube-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/zzn3011q-gif/makefun-rubiks-cube-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A Rubik's Cube solver for the "Build the best Rubik's Cube solver" bounty. It answers every instance of a drawn set — 10 scrambled 3×3 cubes — with a move string in the half-turn metric, as short as it can find within a fixed node budget. It is my own Kociemba two-phase implementation, written from the algorithm's definitions (not a port of the house baseline): a cubie model, combinatorial coordinates (twist, flip, slice, corner and edge permutation), BFS pruning tables built once at startup, and IDA* phase-1 / phase-2 search. Each cube is tried as given, in all 24 rotations, and as its inverse in all 24 rotations — 48 attempts, 500k nodes each — keeping the shortest solution found, and stopping early once an 18-move solution appears. The search is cut off by node count, never by the clock, so two runs on the same set write the same bytes.

## Run it

The program reads `/input/<id>/cube.txt` for each instance and writes `/output/<id>/solution.txt` (moves whitespace-separated, each a face letter alone, with `2`, or with `'`):

```sh
node main.ts
```

Local run on the practice set:

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22, stdlib only, no network, deterministic.

## Measured results

Benchmarked on 1,000 cubes drawn with the kit's own generator (100 sets of 10, seeds `sha256("rubiks-bench/v1/set/<s>")`, recorded in `../rubiks-cube-20261206-tests/sets.json`; the kit's practice set reproduces byte-for-byte). Every solution was verified against the kit's own `Cube` class, an independent implementation. Full per-cube logs (scramble, solution, length, nodes, wall time) are in `../rubiks-cube-20261206-tests/logs/`.

| config | mean len | median | worst | score | slowest 10-cube set* |
|---|---|---|---|---|---|
| **this entry (H)** | **19.11** | 19 | 22 | **699,143** | **15.6 s** |
| F: 48 attempts, no early exit | 19.05 | 19 | 22 | 702,708 | 74.9 s |
| C: 24 rotations + inverse, 1M/attempt | 19.12 | 19 | 21 | 698,354 | 45.4 s† |
| D: C + early exit 18 | 19.18 | 19 | 21 | 695,796 | 54.9 s† |
| E: 500k/attempt + alternating order | 19.41 | 20 | 22 | 683,705 | 12.7 s |
| B: 500k/attempt, 24 rotations + inverse | 19.45 | 20 | 22 | 681,573 | — |
| G: D + 8M node cap per cube | 19.66 | 20 | 22 | 671,879 | 8.2 s |
| A: single orientation, 10M nodes | 19.75 | 20 | 22 | 667,301 | — |
| house baseline (two-phase 1.0.0) | 21.61 | 22 | 22 | 587,909 | 2.8 s |

\* Slowest set including the one-off table build (~2.5 s), on this machine; the wall budget is 60 s and the kit advises keeping the slowest execution near 20 s. † 200-cube subset (sets 0–19); all other rows are the full 1,000 cubes. A and B ran under CPU contention, so their set times are not reported.

Head-to-head on the same 1,000 cubes, same metric: this entry beats the house baseline on **958 cubes, ties 42, loses 0** — mean length 19.11 vs 21.61, score 699,143 vs 587,909 (+111,233). Success rate 100% (1,000/1,000 solved and verified). Length distribution: 14: 2, 15: 6, 16: 34, 17: 58, 18: 155, 19: 311, 20: 355, 21: 78, 22: 1.

Why H and not F: F scores 3,565 points more on average, but its slowest set took 74.9 s — past the 60 s wall, and a run past the wall scores nothing at all. H gives up 0.5% of score for a worst set of 15.6 s, inside the kit's guidance with 4× headroom for a slower sandbox and a harder final set. The 8M node cap (G) was rejected too: it cost 0.48 moves of mean length for time this entry does not need.

---

<sub>Entered on [make.fun](https://make.fun/?ref={referral_code}&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
