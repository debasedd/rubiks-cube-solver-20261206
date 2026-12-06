[![make.fun bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/debasedd/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/debasedd/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

# rubiks-cube-solver-20261206

A Node 22 two-phase Rubik's Cube solver for [make.fun's "Build the best Rubik's Cube solver, 6 December 2026" bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206). It answers a set of 10 scrambled cubes in one run, writing each solution to `/output/<id>/solution.txt`.

How it works: Herbert Kociemba's two-phase algorithm, as cubejs 1.3.2 implements it (`cube.mjs`, `twophase.mjs`, MIT, see NOTICE). `main.ts` runs it in two stages per cube: stage 1 secures a first solution of at most 22 moves, so every instance is always answered; stage 2 spends a fixed node budget per cube looking for strictly shorter solutions. The search counts nodes, never the clock, so two runs on the same set write byte-identical answers.

Run it locally on the kit's practice set:

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Grade it with the kit:

```sh
node cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```
