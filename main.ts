// Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver, 6 December 2026".
//
// Two-phase solver (Herbert Kociemba's algorithm, as cubejs 1.3.2 implements it:
// cube.mjs / twophase.mjs, MIT, see NOTICE) with a node-budgeted search, run on
// six views of each cube:
//
//   the two-phase subgroup is <U, D, R2, F2, L2, B2>, so which axis is "up"
//   changes the solutions the search finds; and the search tree of a cube and
//   of its inverse differ, so the inverse often yields a shorter solution. Each
//   cube is therefore solved on three orientations (U, R, F on top) and on the
//   inverse of each, and the best (shortest) of the six wins. Every search
//   after the first only looks for a solution strictly shorter than the best
//   so far, so it spends its budget on beating the incumbent instead of
//   re-finding it.
//
//   one call searches for the shortest solution it can find within a fixed
//   node budget per cube, continuing after its first solution for shorter ones,
//   as Kociemba's own Cube Explorer does;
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

// Search nodes per view. The first view (U on top, as given) gets the most;
// later views only look for a strictly shorter solution, so they get less.
const NODES = [5_000_000, 4_000_000, 2_500_000, 2_500_000, 2_000_000, 2_000_000];
// Longest solution the budgeted search accepts, and the fallback's first try.
const MAX_LENGTH = 22;

// ---------------------------------------------------------------- whole-cube rotations
// A facelet's 3D position follows the net in cube.mjs: U's rows run B to F,
// D's F to B, F's U to D, B's U to D (seen from behind, so its columns run R
// to L), R's U to D with columns F to B, L's U to D with columns B to F.
// A rotation is a 3x3 integer matrix; it permutes the 54 facelet positions
// and the six face letters the same way a physical turn of the whole cube
// would, so a relabelled cube is the same cube seen from another side and a
// move on it maps back to the same face, same power, on the original cube.

const FACES = 'URFDLB';
const NORMALS = [
  [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1],
];
function xyz(face, r, c) {
  switch (face) {
    case 0: return [c - 1, 1, r - 1];
    case 1: return [1, 1 - r, 1 - c];
    case 2: return [c - 1, 1 - r, 1];
    case 3: return [c - 1, -1, 1 - r];
    case 4: return [-1, 1 - r, c - 1];
    default: return [1 - c, 1 - r, -1];
  }
}
function faceOf(n) {
  if (n[1] === 1) return 0;
  if (n[0] === 1) return 1;
  if (n[2] === 1) return 2;
  if (n[1] === -1) return 3;
  if (n[0] === -1) return 4;
  return 5;
}
function rc(face, x, y, z) {
  switch (face) {
    case 0: return [z + 1, x + 1];
    case 1: return [1 - y, 1 - z];
    case 2: return [1 - y, x + 1];
    case 3: return [1 - z, x + 1];
    case 4: return [1 - y, z + 1];
    default: return [1 - y, 1 - x];
  }
}
function makeRotation(M) {
  const apply = ([x, y, z]) => [
    M[0][0] * x + M[0][1] * y + M[0][2] * z,
    M[1][0] * x + M[1][1] * y + M[1][2] * z,
    M[2][0] * x + M[2][1] * y + M[2][2] * z,
  ];
  const q = new Int8Array(6); // old face letter -> new face letter
  for (let f = 0; f < 6; f++) q[f] = faceOf(apply(NORMALS[f]));
  const perm = new Int8Array(54); // old facelet index -> new facelet index
  for (let f = 0; f < 6; f++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const [nx, ny, nz] = apply(xyz(f, r, c));
        const nf = faceOf(apply(NORMALS[f]));
        const [nr, nc] = rc(nf, nx, ny, nz);
        perm[f * 9 + r * 3 + c] = nf * 9 + nr * 3 + nc;
      }
    }
  }
  const inv = new Int8Array(6); // new face letter -> old face letter
  for (let f = 0; f < 6; f++) inv[q[f]] = f;
  return { perm, q, inv };
}
// Identity (U on top), R on top, F on top.
const ROTATIONS = [
  makeRotation([[1, 0, 0], [0, 1, 0], [0, 0, 1]]),
  makeRotation([[0, -1, 0], [1, 0, 0], [0, 0, 1]]),
  makeRotation([[1, 0, 0], [0, 0, 1], [0, -1, 0]]),
];

function relabel(facelets, rot) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[rot.perm[i]] = FACES[rot.q[FACES.indexOf(facelets[i])]];
  return out.join('');
}

function unmap(moves, rot) {
  return moves.map((m) => rot.inv[(m / 3) | 0] * 3 + (m % 3));
}

// ---------------------------------------------------------------- inverse cube
// The cube that undoes `cube`: its corner permutation is the inverse one with
// orientations negated (mod 3), its edge permutation the inverse one (edge
// orientation is mod 2, so it stays). A solution M of the inverse, inverted
// (reversed, each move inverted), solves the original.
function inverseCube(cube) {
  const inv = new Cube();
  for (let i = 0; i < 8; i++) {
    inv.cp[cube.cp[i]] = i;
    inv.co[cube.cp[i]] = (3 - cube.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    inv.ep[cube.ep[i]] = i;
    inv.eo[cube.ep[i]] = cube.eo[i];
  }
  return inv;
}

function invertMoves(moves) {
  return moves
    .slice()
    .reverse()
    .map((m) => ((m / 3) | 0) * 3 + (m % 3 === 0 ? 2 : m % 3 === 2 ? 0 : 1));
}

// ---------------------------------------------------------------- driver
// The six views, in order: U, inverse of U, R, inverse of R, F, inverse of F.

initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  let best = null;
  let bestLen = MAX_LENGTH + 1;
  for (let v = 0; v < 6; v++) {
    const axis = (v / 2) | 0;
    const inv = v % 2 === 1;
    const rot = ROTATIONS[axis];
    let target = axis === 0 ? cube : Cube.fromFacelets(relabel(facelets, rot));
    if (target === null) throw new Error(`${id}/cube.txt names no cube after rotation`);
    if (inv) target = inverseCube(target);
    // Later views only look for a strictly shorter solution.
    const cap = v === 0 ? MAX_LENGTH : bestLen - 1;
    if (cap < 1) break;
    const found = solve(target, { maxLength: cap, first: false, nodes: NODES[v] });
    if (found.moves !== null && found.moves.length < bestLen) {
      let moves = found.moves;
      if (inv) moves = invertMoves(moves);
      if (axis !== 0) moves = unmap(moves, rot);
      best = moves;
      bestLen = found.moves.length;
    }
  }
  let moves = best;
  if (moves === null) {
    let found = solve(cube, { maxLength: MAX_LENGTH, first: true });
    if (found.moves === null) found = solve(cube, { maxLength: 24, first: true });
    moves = found.moves ?? [];
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
