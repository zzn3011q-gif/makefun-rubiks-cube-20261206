// Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261206.
//
// My own implementation of Herbert Kociemba's two-phase algorithm, written
// from the published method (coordinates, move tables, pruning tables, IDA*
// search), plus my own search driver: best-of-24-rotations plus the inverse
// cube, all under deterministic node budgets (never the clock), so two runs
// on one set answer byte for byte the same.
//
// The cube data below (facelet order, the six face turns as cubie
// permutations) is the competition's own subject definition: the facelet
// string of cube.txt is Kociemba's order, faces U, R, F, D, L, B, and a move
// is a face letter, optionally with 2 or '. The half-turn metric counts
// each of U, U2, U' as one move.
//
// Strategy, in brief: phase 1 searches (iterative deepening, admissible
// pruning from the twist/flip/slice tables) for a sequence taking the cube
// into the subgroup <U, D, R2, F2, L2, B2>; phase 2 finishes inside that
// subgroup with its own pruning tables. The driver runs that search on the
// cube, on its 24 rotations and on its inverse, keeps the shortest solution
// found within the node budget, and always keeps a safe first solution, so
// every cube is answered. See README.md for the measured results.

export const FACES = 'URFDLB';

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB and edges UR, UF, UL, UB,
// DR, DF, DL, DB, FR, FL, BL, BR, numbered so.
const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const f = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET: number[][] = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET: number[][] = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** One face turn as a cubie permutation plus orientation changes (faces U R F D L B). */
export interface MoveCube { cp: number[]; co: number[]; ep: number[]; eo: number[] }
export const BASIC: MoveCube[] = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

/** The 18 moves as cubie cubes: move m is face (m/3) turned (m%3)+1 quarter turns. */
export const MOVES: MoveCube[] = (() => {
  const out: MoveCube[] = [];
  for (let face = 0; face < 6; face++) {
    for (let power = 0; power < 3; power++) {
      let c: MoveCube = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
      for (let k = 0; k <= power; k++) c = multiplyMove(c, BASIC[face]);
      out.push(c);
    }
  }
  return out;
})();

/** a * b: apply b first, then a (the cubejs multiply convention). */
export function multiplyMove(a: MoveCube, b: MoveCube): MoveCube {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let to = 0; to < 8; to++) {
    const from = b.cp[to];
    cp[to] = a.cp[from];
    co[to] = (a.co[from] + b.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = b.ep[to];
    ep[to] = a.ep[from];
    eo[to] = (a.eo[from] + b.eo[to]) % 2;
  }
  return { cp, co, ep, eo };
}

/** A cube in cubie form: cp, co (8 corners), ep, eo (12 edges). */
export class Cubie {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];
  constructor(o?: { cp: number[]; co: number[]; ep: number[]; eo: number[] }) {
    this.cp = o ? o.cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = o ? o.co.slice() : [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = o ? o.ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = o ? o.eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  clone(): Cubie { return new Cubie(this); }
  /** This cube times move-cube m (m applied first, then this). */
  multiply(m: MoveCube): Cubie {
    const cp = new Array(8);
    const co = new Array(8);
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.cp = cp; this.co = co; this.ep = ep; this.eo = eo;
    return this;
  }
  /** Apply move number m (face x 3 + power). */
  turn(m: number): Cubie { return this.multiply(MOVES[m]); }
  apply(moves: number[]): Cubie { for (const m of moves) this.turn(m); return this; }
  isSolved(): boolean {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  /** The inverse cube: undoing this cube's moves. */
  inverse(): Cubie {
    const c = new Cubie();
    for (let i = 0; i < 8; i++) { c.cp[this.cp[i]] = i; c.co[this.cp[i]] = (3 - this.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { c.ep[this.ep[i]] = i; c.eo[this.ep[i]] = this.eo[i]; }
    return c;
  }
  /** The facelet string (Kociemba order, faces U, R, F, D, L, B). */
  toFacelets(): string {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }
  /** The cube a facelet string names, or null when it names none a cube can be in. */
  static fromFacelets(s: string): Cubie | null {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cubie();
    const seenC = new Set<number>();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set<number>();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

/** The name of move number m: U, U2, U', R, ... */
export const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** A move string (moves separated by white space) as move numbers, or null when a token is no move. */
export function parseMoves(text: string): number[] | null {
  const out: number[] = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

/** The inverse of a move sequence: reversed, each move inverted. */
export function invertMoves(moves: number[]): number[] {
  return moves.slice().reverse().map((m) => ((m / 3) | 0) * 3 + (m % 3 === 0 ? 2 : m % 3 === 2 ? 0 : 1));
}

// ---------------------------------------------------------------- coordinates
// A coordinate is a number naming a slice of the cube's state, so a move
// table can step it and a pruning table can bound the distance left.
//   twist  0..2186   corner orientations (base 3, first 7 corners)
//   flip   0..2047   edge orientations (bits, first 11 edges)
//   FRtoBR 0..11879  the four middle-slice edges: where they sit (combination
//                    rank, 0..494) and in what order (Lehmer code, 0..23)
//   URFtoDLF 0..20159  corners 0..5 among the 8 corner positions
//   URtoDF   0..20159  edges 0..5 among the 8 non-slice edge positions
//   URtoUL   0..335    edges 0..2 among the 8 non-slice edge positions
//   UBtoDF   0..335    edges 3..5 among the 8 non-slice edge positions
// The combination rank counts from the end of the position list, so the
// solved slice set (the last four edge positions) ranks 0; that makes the
// phase-2 slice permutation simply FRtoBR % 24, since phase-2 moves never
// move a slice edge out of the slice.

const Cnk = (n: number, k: number): number => {
  if (n < k || k < 0) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; }
  return s;
};
const factorial = (n: number): number => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};

/** Combination rank of the sorted position list Q, counting from the end. */
function combRank(Q: number[], n: number): number {
  const k = Q.length;
  let a = 0;
  for (let i = 0; i < k; i++) a += Cnk(n - 1 - Q[i], k - i);
  return a;
}
/** Combination rank of the sorted position list Q, counting from the start. */
function combRankStart(Q: number[]): number {
  let a = 0;
  for (let i = 0; i < Q.length; i++) a += Cnk(Q[i], i + 1);
  return a;
}
/** Invert combRankStart: the sorted position list of rank a (k of n positions). */
function combUnrankStart(a: number, n: number, k: number): number[] {
  const Q: number[] = new Array(k);
  let rest = a;
  let cap = n;
  for (let i = k - 1; i >= 0; i--) {
    let q = i;
    while (q + 1 < cap && Cnk(q + 1, i + 1) <= rest) q++;
    Q[i] = q;
    rest -= Cnk(q, i + 1);
    cap = q;
  }
  return Q;
}
/** Invert combRank: the sorted position list of rank a (k of n positions). */
function combUnrank(a: number, n: number, k: number): number[] {
  // Work in reversed positions r_i = n-1-q_{k-i+1}: a = sum C(r_i, i), r_1 < ... < r_k.
  const r: number[] = new Array(k);
  let rest = a;
  let cap = n;
  for (let i = k; i >= 1; i--) {
    let c = i - 1;
    while (c + 1 < cap && Cnk(c + 1, i) <= rest) c++;
    r[i - 1] = c;
    rest -= Cnk(c, i);
    cap = c;
  }
  const Q: number[] = new Array(k);
  for (let i = 0; i < k; i++) Q[i] = n - 1 - r[k - 1 - i];
  return Q;
}

/** Lehmer code of `order` (a permutation of the sorted piece values). */
function lehmerCode(order: number[]): number {
  const k = order.length;
  const sorted = [...order].sort((x, y) => x - y);
  let b = 0;
  for (let j = 0; j < k; j++) {
    const d = sorted.indexOf(order[j]);
    b = b * (k - j) + d;
    sorted.splice(d, 1);
  }
  return b;
}
/** Invert lehmerCode: the order of the sorted piece values with code b. */
function lehmerDecode(b: number, pieces: number[]): number[] {
  const k = pieces.length;
  const sorted = [...pieces].sort((x, y) => x - y);
  const order: number[] = new Array(k);
  let rest = b;
  for (let j = 0; j < k; j++) {
    const f = factorial(k - 1 - j);
    const d = (rest / f) | 0;
    rest -= d * f;
    order[j] = sorted.splice(d, 1)[0];
  }
  return order;
}

/**
 * A permutation coordinate over `pieces` (piece values) within `universe`
 * (positions, in order): index = combRank * k! + lehmerCode.
 * get reads a cube's permutation array; set writes one (other pieces fall
 * into the remaining positions in increasing order, orientations untouched).
 */
function permGet(perm: number[], pieces: number[], universe: number[], start: boolean): number {
  const k = pieces.length;
  const n = universe.length;
  const Q: number[] = [];
  const order: number[] = [];
  for (let u = 0; u < n; u++) {
    const v = perm[universe[u]];
    if (pieces.includes(v)) { Q.push(u); order.push(v); }
  }
  // `start` = count the chosen positions from the start (used by URFtoDLF,
  // URtoDF, URtoUL, UBtoDF, so the solved state ranks 0 and the in-H
  // sub-coordinates stay below 336 for the merge); false counts from the
  // end (used only by FRtoBR, so the solved slice set ranks 0 and the
  // phase-2 slice coordinate equals the slice permutation).
  const a = start ? combRankStart(Q) : combRank(Q, n);
  return a * factorial(k) + lehmerCode(order);
}
function permSet(perm: number[], pieces: number[], universe: number[], index: number, start: boolean): void {
  const k = pieces.length;
  const n = universe.length;
  const fact = factorial(k);
  const a = (index / fact) | 0;
  const b = index % fact;
  const Q = start ? combUnrankStart(a, n, k) : combUnrank(a, n, k);
  const order = lehmerDecode(b, pieces);
  const usedPos = new Set<number>();
  for (let j = 0; j < k; j++) {
    perm[universe[Q[j]]] = order[j];
    usedPos.add(Q[j]);
  }
  // Remaining pieces (all values not in `pieces`) fill the remaining
  // universe positions in increasing order; positions outside the universe
  // keep their home piece.
  const all = perm.length === 8 ? [0, 1, 2, 3, 4, 5, 6, 7] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const remaining = all.filter((v) => !pieces.includes(v));
  let ri = 0;
  for (let u = 0; u < n; u++) {
    if (!usedPos.has(u)) perm[universe[u]] = remaining[ri++];
  }
  for (let p = 0; p < perm.length; p++) {
    if (!universe.includes(p)) perm[p] = p;
  }
}

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const CORNERS_8 = [0, 1, 2, 3, 4, 5, 6, 7];
const EDGES_12 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const NON_SLICE_EDGES = [0, 1, 2, 3, 4, 5, 6, 7];

const coordGet = {
  twist(c: Cubie): number {
    let v = 0;
    for (let i = 0; i <= 6; i++) v = 3 * v + c.co[i];
    return v;
  },
  flip(c: Cubie): number {
    let v = 0;
    for (let i = 0; i <= 10; i++) v = 2 * v + c.eo[i];
    return v;
  },
  FRtoBR(c: Cubie): number { return permGet(c.ep, [8, 9, 10, 11], EDGES_12, false); },
  URFtoDLF(c: Cubie): number { return permGet(c.cp, [0, 1, 2, 3, 4, 5], CORNERS_8, true); },
  URtoDF(c: Cubie): number { return permGet(c.ep, [0, 1, 2, 3, 4, 5], NON_SLICE_EDGES, true); },
  URtoUL(c: Cubie): number { return permGet(c.ep, [0, 1, 2], EDGES_12, true); },
  UBtoDF(c: Cubie): number { return permGet(c.ep, [3, 4, 5], EDGES_12, true); },
};
const coordSet = {
  twist(c: Cubie, v: number): void {
    let parity = 0;
    for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; parity += c.co[i]; v = (v / 3) | 0; }
    c.co[7] = (3 - (parity % 3)) % 3;
  },
  flip(c: Cubie, v: number): void {
    let parity = 0;
    for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; parity += c.eo[i]; v = (v / 2) | 0; }
    c.eo[11] = (2 - (parity % 2)) % 2;
  },
  FRtoBR(c: Cubie, v: number): void { permSet(c.ep, [8, 9, 10, 11], EDGES_12, v, false); },
  URFtoDLF(c: Cubie, v: number): void { permSet(c.cp, [0, 1, 2, 3, 4, 5], CORNERS_8, v, true); },
  URtoDF(c: Cubie, v: number): void { permSet(c.ep, [0, 1, 2, 3, 4, 5], NON_SLICE_EDGES, v, true); },
  URtoUL(c: Cubie, v: number): void { permSet(c.ep, [0, 1, 2], EDGES_12, v, true); },
  UBtoDF(c: Cubie, v: number): void { permSet(c.ep, [3, 4, 5], EDGES_12, v, true); },
};

/** Corner permutation parity (0 even, 1 odd) of a cube. */
export function cornerParity(c: Cubie): number {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}

// Test-only exports (also used by the test harness): the coordinate
// accessors.
export const COORD_GET = coordGet;
export const COORD_SET = coordSet;
export const N_SIZES = { N_TWIST, N_FLIP, N_FRtoBR, N_SLICE1, N_SLICE2, N_URFtoDLF, N_URtoDF, N_URtoUL, N_UBtoDF };

// ---------------------------------------------------------------- tables
// Move tables step a coordinate by a move; pruning tables give an admissible
// lower bound on the moves left (BFS distance from the solved state, built
// with a queue, not a scan). Phase 1 keys on (twist, slice) and (flip,
// slice); phase 2 keys on (slicePerm, URFtoDLF, parity) and (slicePerm,
// URtoDF, parity). All tables are built once, deterministically, at startup.

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
/** Parity flips when a move swaps two corners an odd number of times. */
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** The moves allowed after a move of face f: never the same face twice, and
 *  opposite faces only in the order U D, R L, F B (the generator's rule too).
 *  `last` 6 means "no previous move". */
const NEXT1: Int8Array[] = Array.from({ length: 7 }, (_, last) => {
  const out: number[] = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) {
      for (let p = 0; p < 3; p++) out.push(face * 3 + p);
    }
  }
  return Int8Array.from(out);
});
const NEXT2: Int8Array[] = Array.from({ length: 7 }, (_, last) =>
  Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

interface Tables {
  twist: Int32Array; flip: Int32Array; FRtoBR: Int32Array;
  URFtoDLF: Int32Array; URtoDF: Int32Array; URtoUL: Int32Array; UBtoDF: Int32Array;
  merge: Int32Array;
  sliceTwist: Uint8Array; sliceFlip: Uint8Array;
  sliceURFtoDLFParity: Uint8Array; sliceURtoDFParity: Uint8Array;
  ready: boolean;
}
const T = {} as Tables;

// Test-only export: the built tables.
export const TABLES = T;

function moveTable(coord: keyof typeof coordGet, size: number): Int32Array {
  const table = new Int32Array(size * 18);
  const cube = new Cubie();
  for (let i = 0; i < size; i++) {
    coordSet[coord](cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube.turn(j * 3);
        table[i * 18 + j * 3 + k] = coordGet[coord](cube);
      }
      cube.turn(j * 3);
    }
  }
  return table;
}

function pruningTable(size: number, origin: number, moves: readonly number[], next: (i: number, m: number) => number): Uint8Array {
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  table[origin] = 0;
  queue[tail++] = origin;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i];
    for (const m of moves) {
      const j = next(i, m);
      if (table[j] === 255) {
        table[j] = d + 1;
        queue[tail++] = j;
      }
    }
  }
  return table;
}

/** Builds every table once. */
export function initTables(): void {
  if (T.ready) return;
  T.twist = moveTable('twist', N_TWIST);
  T.flip = moveTable('flip', N_FLIP);
  T.FRtoBR = moveTable('FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable('URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable('URtoDF', N_URtoDF);
  T.URtoUL = moveTable('URtoUL', N_URtoUL);
  T.UBtoDF = moveTable('UBtoDF', N_UBtoDF);
  // URtoDF from URtoUL + UBtoDF, computed straight from the decoded
  // coordinates. Only the in-H values (both < 336: with the from-start
  // convention over 12 positions, rank <= 55 keeps the positions inside
  // 0..7) are meaningful, so the table is 336 x 336. The two tracked sets
  // (edges 0..2 and 3..5) must not share a position; together they name
  // edges 0..5 among the 8 non-slice positions.
  const N_MERGE = 336;
  T.merge = new Int32Array(N_MERGE * N_MERGE);
  for (let x = 0; x < N_MERGE; x++) {
    const qx = combUnrankStart((x / 6) | 0, 12, 3);
    const ox = lehmerDecode(x % 6, [0, 1, 2]);
    for (let y = 0; y < N_MERGE; y++) {
      const qy = combUnrankStart((y / 6) | 0, 12, 3);
      const oy = lehmerDecode(y % 6, [3, 4, 5]);
      let clash = false;
      for (const q of qy) if (qx.includes(q)) { clash = true; break; }
      if (clash) { T.merge[x * N_MERGE + y] = -1; continue; }
      const pos: { q: number; v: number }[] = [];
      for (let j = 0; j < 3; j++) pos.push({ q: qx[j], v: ox[j] });
      for (let j = 0; j < 3; j++) pos.push({ q: qy[j], v: oy[j] });
      pos.sort((p, q) => p.q - q.q);
      const Q = pos.map((p) => p.q);
      const order = pos.map((p) => p.v);
      T.merge[x * N_MERGE + y] = combRankStart(Q) * 720 + lehmerCode(order);
    }
  }
  const all18 = Array.from({ length: 18 }, (_, m) => m);
  const solved = new Cubie();
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, coordGet.twist(solved) * N_SLICE1 + ((coordGet.FRtoBR(solved) / N_SLICE2) | 0), all18, (i, m) => {
    const slice = i % N_SLICE1;
    const twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * N_SLICE2 * 18 + m] / N_SLICE2) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, coordGet.flip(solved) * N_SLICE1 + ((coordGet.FRtoBR(solved) / N_SLICE2) | 0), all18, (i, m) => {
    const slice = i % N_SLICE1;
    const flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * N_SLICE2 * 18 + m] / N_SLICE2) | 0);
  });
  // Phase-2 tables are keyed (coord, slicePerm, parity); the solved state is
  // coord solved, slicePerm 0, parity 0. In phase 2 the slice edges never
  // leave the slice, so FRtoBR stays a pure permutation (0..23) and the
  // FRtoBR move table steps it directly.
  const p2origin = (get: (c: Cubie) => number): number => {
    const c = new Cubie();
    return (get(c) * N_SLICE2 + 0) * 2 + 0;
  };
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * 2, p2origin(coordGet.URFtoDLF), MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * 2, p2origin(coordGet.URtoDF), MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
}

// ---------------------------------------------------------------- the search
// Phase 1 by iterative deepening into <U, D, R2, F2, L2, B2>, then for each
// phase-1 solution phase 2 inside the moves left. The search keeps looking
// for shorter solutions until its node budget is spent (or `first` stops it
// at the first one). It counts nodes, never the clock, so it is
// deterministic: the same cube and budget always give the same answer.

export interface SolveOptions {
  maxLength?: number;
  nodes?: number;
  first?: boolean;
  reverse?: boolean;
}
export interface SolveResult { moves: number[] | null; nodes: number }

export function solve(cube: Cubie, opts: SolveOptions = {}): SolveResult {
  initTables();
  const maxLength = opts.maxLength ?? 22;
  const nodeCap = opts.nodes ?? Infinity;
  const first = opts.first ?? false;
  const reverse = opts.reverse ?? false;
  const flip0 = coordGet.flip(cube);
  const twist0 = coordGet.twist(cube);
  const frtobr0 = coordGet.FRtoBR(cube);
  const slice0 = (frtobr0 / N_SLICE2) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = coordGet.URFtoDLF(cube);
  const urtoul0 = coordGet.URtoUL(cube);
  const ubtodf0 = coordGet.UBtoDF(cube);

  const path = new Int8Array(64);
  let best: number[] | null = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip: number, twist: number, slice: number): number =>
    Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
  const dist2 = (urtodf: number, urftodlf: number, frtobr: number, parity: number): number =>
    Math.max(
      T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity],
      T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity],
    );

  function phase2(depth: number, togo: number, urtodf: number, urftodlf: number, frtobr: number, parity: number, last: number): boolean {
    if (++spent > nodeCap) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    if (reverse) {
      for (let k = next.length - 1; k >= 0; k--) {
        const m = next[k];
        path[depth] = m;
        if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
        if (stop) return false;
      }
    } else {
      for (let k = 0; k < next.length; k++) {
        const m = next[k];
        path[depth] = m;
        if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
        if (stop) return false;
      }
    }
    return false;
  }

  function startPhase2(d1: number): void {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth: number, togo: number, flip: number, twist: number, slice: number, last: number): void {
    if (++spent > nodeCap) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    if (reverse) {
      for (let k = next.length - 1; k >= 0; k--) {
        const m = next[k];
        path[depth] = m;
        phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * N_SLICE2 * 18 + m] / N_SLICE2) | 0, (m / 3) | 0);
        if (stop) return;
      }
    } else {
      for (let k = 0; k < next.length; k++) {
        const m = next[k];
        path[depth] = m;
        phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * N_SLICE2 * 18 + m] / N_SLICE2) | 0, (m / 3) | 0);
        if (stop) return;
      }
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodeCap === Infinity ? spent : nodeCap) };
}

// ---------------------------------------------------------------- rotations
// The 24 rotations of the cube, as 3x3 matrices, with the facelet
// permutation and face map each induces. Rotating a facelet string also
// renames its letters by the face map, so the rotated string still names a
// cube with matching centres. A solution of the rotated cube maps back by
// sending each move's face through the inverse face map, same power.

const FACE_NORMAL: Record<string, number[]> = {
  U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1],
};
function faceletPos(face: string, r: number, c: number): number[] {
  switch (face) {
    case 'U': return [c - 1, 1, r - 1];
    case 'D': return [c - 1, -1, 1 - r];
    case 'R': return [1, 1 - r, 1 - c];
    case 'L': return [-1, 1 - r, c - 1];
    case 'F': return [c - 1, 1 - r, 1];
    default: return [1 - c, 1 - r, -1];
  }
}
function posToFacelet(x: number, y: number, z: number, n: number[]): [number, number, number] {
  const [nx, ny, nz] = n;
  if (ny === 1) return [0, z + 1, x + 1];
  if (ny === -1) return [3, 1 - z, x + 1];
  if (nx === 1) return [1, 1 - y, 1 - z];
  if (nx === -1) return [4, 1 - y, z + 1];
  if (nz === 1) return [2, 1 - y, x + 1];
  return [5, 1 - y, 1 - x];
}
const matVec = (M: number[][], v: number[]): number[] => [
  M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
  M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
  M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2],
];
const det3 = (M: number[][]): number =>
  M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1])
  - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0])
  + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);

export interface Rotation { perm: number[]; faceMap: Record<string, string> }
export const ROTATIONS: Rotation[] = (() => {
  const out: Rotation[] = [];
  const axes = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const p of axes) {
    for (const s1 of [1, -1]) for (const s2 of [1, -1]) for (const s3 of [1, -1]) {
      const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      M[0][p[0]] = s1; M[1][p[1]] = s2; M[2][p[2]] = s3;
      if (det3(M) !== 1) continue;
      const perm = new Array(54);
      for (let f = 0; f < 6; f++) {
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) {
            const q = matVec(M, faceletPos(FACES[f], r, c));
            const nq = matVec(M, FACE_NORMAL[FACES[f]]);
            const [nf, nr, nc] = posToFacelet(q[0], q[1], q[2], nq);
            perm[nf * 9 + nr * 3 + nc] = f * 9 + r * 3 + c;
          }
        }
      }
      const faceMap: Record<string, string> = {};
      for (const f of FACES) {
        const n = matVec(M, FACE_NORMAL[f]);
        faceMap[f] = [...FACES].find((g) => FACE_NORMAL[g].join() === n.join()) as string;
      }
      out.push({ perm, faceMap });
    }
  }
  return out;
})();

/** The facelet string of the cube rotated by ROTATIONS[i]. */
export function rotateFacelets(s: string, i: number): string {
  const { perm, faceMap } = ROTATIONS[i];
  const out = new Array(54);
  for (let j = 0; j < 54; j++) out[j] = faceMap[s[perm[j]]];
  return out.join('');
}
/** Map a solution of the rotated cube back to the original cube. */
export function unrotateMoves(moves: number[], i: number): number[] {
  const { faceMap } = ROTATIONS[i];
  const inv: Record<string, string> = {};
  for (const f of FACES) inv[faceMap[f]] = f;
  return moves.map((m) => FACES.indexOf(inv[FACES[(m / 3) | 0]]) * 3 + (m % 3));
}

// ---------------------------------------------------------------- the driver
export interface DriverConfig {
  /** Node budget for the safety run on the cube as given. */
  safetyNodes: number;
  /** Node budget per rotation / inverse attempt. */
  perOrientationNodes: number;
  /** Try the inverse cube too (and, with inverseRotations, its rotations). */
  useInverse: boolean;
  /** Also try the 24 rotations of the inverse cube. */
  inverseRotations: boolean;
  /** Stop trying orientations once a solution this short is found (0 = never). */
  earlyExitLen: number;
  /** Alternate normal / reversed move order across orientations. */
  reverseAlternate: boolean;
  /** Cap on total nodes spent on one cube across all attempts (0 = no cap).
   * Bounds the worst-case time of a hard cube that never reaches the early
   * exit: the safety run always completes, then orientations stop once the
   * cap is passed, keeping the best solution found so far. */
  maxNodes: number;
}
export const DEFAULT_CONFIG: DriverConfig = {
  safetyNodes: 8_000_000,
  perOrientationNodes: 1_000_000,
  useInverse: true,
  inverseRotations: false,
  earlyExitLen: 18,
  reverseAlternate: false,
  maxNodes: 0,
};

export interface DriverResult {
  moves: number[] | null;
  nodes: number;
  attempts: number;
}

/**
 * Solve one cube: a safe first solution on the cube as given, then the same
 * search on its rotations (and its inverse), keeping the shortest. All
 * budgets are node counts, never wall time, so the answer is deterministic.
 */
export function solveBest(facelets: string, cfg: DriverConfig = DEFAULT_CONFIG): DriverResult {
  initTables();
  const cube = Cubie.fromFacelets(facelets);
  if (cube === null) return { moves: null, nodes: 0, attempts: 0 };
  if (cube.isSolved()) return { moves: [], nodes: 0, attempts: 0 };
  let best: number[] | null = null;
  let nodes = 0;
  let attempts = 0;
  const consider = (moves: number[] | null): void => {
    if (moves && (!best || moves.length < best.length)) best = moves;
  };

  // Safety: a first solution on the cube as given, with a generous budget.
  {
    const r = solve(cube, { maxLength: 22, nodes: cfg.safetyNodes, first: false });
    nodes += r.nodes;
    attempts++;
    consider(r.moves);
  }
  const goodEnough = (): boolean => cfg.earlyExitLen > 0 && best !== null && best.length <= cfg.earlyExitLen;
  const cap = cfg.maxNodes ?? 0;
  const underCap = (): boolean => cap === 0 || nodes < cap;

  // Improvement: the 24 rotations (identity already covered by the safety run).
  const identityIndex = ROTATIONS.findIndex((rt) => rt.perm.every((v, j) => v === j));
  let orient = 0;
  for (let i = 0; i < ROTATIONS.length && !goodEnough() && underCap(); i++) {
    if (i === identityIndex) continue;
    const rc = Cubie.fromFacelets(rotateFacelets(facelets, i));
    if (rc === null) continue;
    const r = solve(rc, { maxLength: 22, nodes: cfg.perOrientationNodes, first: false, reverse: cfg.reverseAlternate && orient % 2 === 1 });
    nodes += r.nodes;
    attempts++;
    orient++;
    if (r.moves) consider(unrotateMoves(r.moves, i));
  }
  // The inverse cube, and optionally its rotations.
  if (cfg.useInverse && !goodEnough() && underCap()) {
    const inv = cube.inverse();
    const r = solve(inv, { maxLength: 22, nodes: cfg.perOrientationNodes, first: false, reverse: cfg.reverseAlternate && orient % 2 === 1 });
    nodes += r.nodes;
    attempts++;
    orient++;
    if (r.moves) consider(invertMoves(r.moves));
    if (cfg.inverseRotations) {
      for (let i = 0; i < ROTATIONS.length && !goodEnough() && underCap(); i++) {
        if (i === identityIndex) continue;
        const rs = rotateFacelets(inv.toFacelets(), i);
        const rc = Cubie.fromFacelets(rs);
        if (rc === null) continue;
        const rr = solve(rc, { maxLength: 22, nodes: cfg.perOrientationNodes, first: false, reverse: cfg.reverseAlternate && orient % 2 === 1 });
        nodes += rr.nodes;
        attempts++;
        orient++;
        if (rr.moves) consider(invertMoves(unrotateMoves(rr.moves, i)));
      }
    }
  }
  // Last resort: a longer, first-only search on the cube as given.
  if (best === null) {
    const r = solve(cube, { maxLength: 24, nodes: 30_000_000, first: true });
    nodes += r.nodes;
    attempts++;
    consider(r.moves);
  }
  return { moves: best, nodes, attempts };
}
