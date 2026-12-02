# nonogram-solver-01-run-20261202

[![bounty](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Riodisyaaa/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Riodisyaaa/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

A nonogram solver for the [make.fun bounty](https://make.fun/bounty/nonogram-solver-01-run-20261202): one program answers 10 puzzles in a single 60-second run.

## How it works

`main.ts` (Node 22, no dependencies) solves each puzzle with:

1. **Exact line solving** — every row and column is solved exactly with a
   forward/backward placement DP (which cells can be empty, which cells some
   block must cover), propagated to a fixed point with dirty-line tracking.
2. **Probing** — each unknown cell is tried both ways; a value that
   contradicts is ruled out, and cells both trials agree on are fixed.
   Trials propagate from the single changed cell only, so each trial costs a
   few line solves.
3. **Depth-first search** — branching on the first unknown cell of the line
   with the fewest unknowns, filled first, with propagation at every node.

## Determinism

The wall clock is never read and nothing random is used. The run is bounded
by counted line solves (a per-puzzle work budget by size), so two executions
write byte-identical output.

## Practice set

On the kit's practice set the solver answers 6 of 10 puzzles exactly
(i001–i006, all sizes up to 49×40) for a practice score of **600,000**,
against the house baseline's 200,000. The four 60–70 puzzles are a harder
class: line solving leaves nearly every cell unknown and even the kit's
reference search spends 2,000,000 line solves on one without solving it, so
they get a small bounded effort and a valid best-effort answer.

## Run locally

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
