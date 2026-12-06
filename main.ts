// Rubik's Cube solver entry for make.fun's "Build the best Rubik's Cube
// solver, 6 December 2026" (rubiks-cube-solver-01-run-20261206).
//
// Reads every instance of a set — /input/<id>/cube.txt, a 54-letter facelet
// string in Kociemba order (faces U, R, F, D, L, B) — and writes the solving
// move string to /output/<id>/solution.txt (moves whitespace-separated,
// each a face letter alone, with 2, or with ', in the half-turn metric).
//
// The solver is my own Kociemba two-phase implementation (solver.ts):
// cubie model, combinatorial coordinates, BFS pruning tables built once at
// startup, IDA* phase-1 / phase-2 search with node budgets (never the
// clock), tried on the cube as given, its 24 rotations, and its inverse, so
// the best of many orientations wins. Deterministic: the same input always
// yields the same bytes, because every search is cut off by node count,
// never by wall time. No network, no environment reads, stdlib only.
//
// Local run on the practice set:
//   mkdir -p out && MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { initTables, solveBest, type DriverConfig } from './solver.ts';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Search configuration, chosen by the 1,000-cube benchmark in tests/:
// 24 rotations + the inverse cube's 24 rotations (48 attempts), 500k nodes
// per attempt, stop once a solution of 18 moves or fewer is found. On
// 1,000 kit-drawn cubes it solved 100% with mean length 19.11 (median 19,
// worst 22) vs the house baseline's 21.61, score 699,143 vs 587,909 —
// beating the baseline on 958 cubes, tying 42, losing none — while the
// slowest 10-cube set took 15.6 s including table build, inside the kit's
// 20 s guidance for the 60 s wall. The no-early-exit variant scored
// marginally higher (702,708) but its slowest set took 74.9 s, past the
// wall: a timeout scores nothing, so the early exit is the right trade.
// See README.md for the full comparison.
const CONFIG: DriverConfig = {
  safetyNodes: 500_000,
  perOrientationNodes: 500_000,
  useInverse: true,
  inverseRotations: true,
  earlyExitLen: 18,
  reverseAlternate: false,
  maxNodes: 0,
};

const FACES = 'URFDLB';
const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const { moves } = solveBest(facelets, CONFIG);
  mkdirSync(join(O, id), { recursive: true });
  // solveBest always answers a valid cube (safety run plus a last-resort
  // search); an unreadable facelet string still gets a well-formed file.
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
