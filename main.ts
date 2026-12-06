// Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver, 6 December 2026".
//
// Two-phase solver (Herbert Kociemba's algorithm, as cubejs 1.3.2 implements it:
// cube.mjs / twophase.mjs, MIT, see NOTICE) with a node-budgeted search:
//
//   one call searches for the shortest solution it can find within a fixed
//   node budget per cube (10M nodes), continuing after its first solution for
//   shorter ones, as Kociemba's own Cube Explorer does;
//   if the budget runs out before any solution (a hard cube), a second call
//   takes the first solution of at most 22 moves instead, so the entry always
//   answers all ten instances and passes the gate.
//
// Deterministic: the search counts nodes, never the clock. No randomness, no
// time reads, no environment reads except the input/output directories (which
// only say where the files are). Two runs on the same set write byte-identical
// answers. The whole set shares one process: tables are built once, then each
// cube is solved in turn inside the 60 s wall budget for the set.
//
// Local run on the practice set:
//   mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Search nodes per cube for the budgeted search. The fallback below only runs
// when a cube spends this whole budget without a solution, so the two calls
// together stay near this per cube on every set the budget fits.
const NODES_PER_CUBE = 10_000_000;
// Longest solution the budgeted search accepts, and the fallback's first try.
const MAX_LENGTH = 22;

initTables();
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  let found = solve(cube, { maxLength: MAX_LENGTH, first: false, nodes: NODES_PER_CUBE });
  if (found.moves === null) found = solve(cube, { maxLength: MAX_LENGTH, first: true });
  if (found.moves === null) found = solve(cube, { maxLength: 24, first: true });
  const moves = found.moves ?? [];
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
