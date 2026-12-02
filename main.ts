// Nonogram solver — exact line solving, probing, and depth-first search.
// Written from scratch for nonogram-solver-01-run-20261202.
//
// Method: every row/column is solved exactly with a forward/backward placement
// DP (which cells can be empty, which cells some block must cover). Lines are
// propagated to a fixed point, then unknown cells on the most constrained line
// are probed both ways (a value that contradicts is ruled out; cells both
// trials agree on are fixed), and whatever is left is searched depth-first,
// branching on the first unknown cell of the line with fewest unknowns.
// Determinism: the wall clock is never read and nothing random is used; the
// whole run is bounded by counted line solves, so two runs write identical
// bytes. Every instance is always answered in format (unsolved leftovers are
// written as empty cells).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

interface Puzzle {
  W: number;
  H: number;
  rows: number[][];
  cols: number[][];
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const dims = lines[0]!.trim().split(/\s+/).map(Number);
  const W = dims[0]!;
  const H = dims[1]!;
  const clue = (s: string): number[] => (s.trim() === '0' ? [] : s.trim().split(/\s+/).map(Number));
  return {
    W,
    H,
    rows: lines.slice(1, 1 + H).map(clue),
    cols: lines.slice(1 + H, 1 + H + W).map(clue),
  };
}

// Counted work: one unit per line solved. A puzzle's search stops when its
// budget is spent, so the run's cost depends only on the puzzles, never on
// timing or machine speed.
interface Work {
  n: number;
  limit: number;
  over: boolean;
}

// Exact solver for one line. `cells` holds UNKNOWN/FILLED/EMPTY; `blocks` the
// clue. `out` receives the deduced value per cell (UNKNOWN where the line
// alone cannot decide). Returns false when no placement fits the clue.
class LineSolver {
  private pref: Uint8Array;
  private suff: Uint8Array;
  private filledPref: Int32Array;
  private emptyPref: Int32Array;
  private canEmpty: Uint8Array;
  private fillMark: Int32Array;

  constructor(maxLen: number, maxBlocks: number) {
    const rows = maxBlocks + 1;
    const cols = maxLen + 1;
    this.pref = new Uint8Array(rows * cols);
    this.suff = new Uint8Array(rows * cols);
    this.filledPref = new Int32Array(maxLen + 1);
    this.emptyPref = new Int32Array(maxLen + 1);
    this.canEmpty = new Uint8Array(maxLen);
    this.fillMark = new Int32Array(maxLen + 1);
  }

  solve(cells: Int8Array, blocks: number[], out: Int8Array): boolean {
    const L = cells.length;
    const k = blocks.length;
    const S = L + 1;
    const { pref, suff, filledPref, emptyPref, canEmpty, fillMark } = this;
    for (let i = 0; i < L; i++) {
      filledPref[i + 1] = filledPref[i] + (cells[i] === FILLED ? 1 : 0);
      emptyPref[i + 1] = emptyPref[i] + (cells[i] === EMPTY ? 1 : 0);
    }
    const noFilled = (a: number, b: number): boolean => filledPref[b]! - filledPref[a]! === 0;
    const noEmpty = (a: number, b: number): boolean => emptyPref[b]! - emptyPref[a]! === 0;

    // pref[j][i]: blocks 0..j-1 fit inside cells [0, i).
    for (let i = 0; i <= L; i++) pref[i] = noFilled(0, i) ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      const len = blocks[j - 1]!;
      const base = j * S;
      const prev = (j - 1) * S;
      pref[base] = 0; // j blocks cannot fit in zero cells; never written by the loop below.
      for (let i = 1; i <= L; i++) {
        let ok = 0;
        // Cell i-1 stays empty after the first j blocks.
        if (cells[i - 1] !== FILLED && pref[base + i - 1]) ok = 1;
        // Or block j-1 ends exactly at i.
        if (!ok) {
          const s = i - len;
          if (s >= 0 && noEmpty(s, i)) {
            if (j === 1) ok = pref[s] ? 1 : 0;
            else if (s >= 1 && cells[s - 1] !== FILLED && pref[prev + s - 1]) ok = 1;
          }
        }
        pref[base + i] = ok;
      }
    }
    if (!pref[k * S + L]) return false;

    // suff[j][i]: blocks j..k-1 fit inside cells [i, L).
    const kBase = k * S;
    for (let i = 0; i <= L; i++) suff[kBase + i] = noFilled(i, L) ? 1 : 0;
    for (let j = k - 1; j >= 0; j--) {
      const len = blocks[j]!;
      const base = j * S;
      const next = (j + 1) * S;
      suff[base + L] = 0; // blocks remain but no cells are left; never written by the loop below.
      for (let i = L - 1; i >= 0; i--) {
        let ok = 0;
        // Cell i stays empty before the remaining blocks.
        if (cells[i] !== FILLED && suff[base + i + 1]) ok = 1;
        // Or block j starts exactly at i.
        if (!ok) {
          const e = i + len;
          if (e <= L && noEmpty(i, e)) {
            if (j === k - 1) ok = suff[kBase + e] ? 1 : 0;
            else if (e < L && cells[e] !== FILLED && suff[next + e + 1]) ok = 1;
          }
        }
        suff[base + i] = ok;
      }
    }

    // A cell can be empty when some split of the blocks leaves it out.
    canEmpty.fill(0, 0, L);
    for (let j = 0; j <= k; j++) {
      const base = j * S;
      for (let c = 0; c < L; c++) {
        if (pref[base + c] && suff[base + c + 1]) canEmpty[c] = 1;
      }
    }
    // A cell can be filled when some block has a legal placement covering it.
    fillMark.fill(0, 0, L + 1);
    for (let j = 0; j < k; j++) {
      const len = blocks[j]!;
      for (let s = 0; s + len <= L; s++) {
        if (!noEmpty(s, s + len)) continue;
        const leftOk =
          j === 0 ? pref[s] === 1 : s >= 1 && cells[s - 1] !== FILLED && pref[j * S + s - 1] === 1;
        if (!leftOk) continue;
        const e = s + len;
        const rightOk =
          j === k - 1
            ? suff[kBase + e] === 1
            : e < L && cells[e] !== FILLED && suff[(j + 1) * S + e + 1] === 1;
        if (!rightOk) continue;
        fillMark[s]++;
        fillMark[e]--;
      }
    }

    let run = 0;
    for (let c = 0; c < L; c++) {
      run += fillMark[c]!;
      const canF = run > 0;
      const canE = canEmpty[c] === 1;
      if (cells[c] !== UNKNOWN) {
        out[c] = cells[c]!;
        continue;
      }
      if (!canF && !canE) return false;
      out[c] = canF && !canE ? FILLED : !canF && canE ? EMPTY : UNKNOWN;
    }
    return true;
  }
}

type Status = 'solved' | 'stuck' | 'contradiction';

// Line solving to a fixed point on `grid` (changed in place). Only lines in
// the dirty sets are re-solved; a changed line dirties its crossing lines.
function propagate(
  p: Puzzle,
  grid: Int8Array,
  ls: LineSolver,
  work: Work,
  rowDirty?: Uint8Array,
  colDirty?: Uint8Array,
): Status {
  const { W, H } = p;
  const rDirty = rowDirty ?? new Uint8Array(H).fill(1);
  const cDirty = colDirty ?? new Uint8Array(W).fill(1);
  const rowCells = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colCells = new Int8Array(H);
  const colOut = new Int8Array(H);
  let changed = true;
  while (changed) {
    changed = false;
    for (let y = 0; y < H; y++) {
      if (!rDirty[y]) continue;
      rDirty[y] = 0;
      let unk = 0;
      for (let x = 0; x < W; x++) {
        rowCells[x] = grid[y * W + x]!;
        if (rowCells[x] === UNKNOWN) unk++;
      }
      if (unk === 0) continue;
      if (++work.n > work.limit) {
        work.over = true;
        return 'stuck';
      }
      if (!ls.solve(rowCells, p.rows[y]!, rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowCells[x]) {
          grid[y * W + x] = rowOut[x]!;
          cDirty[x] = 1;
          changed = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!cDirty[x]) continue;
      cDirty[x] = 0;
      let unk = 0;
      for (let y = 0; y < H; y++) {
        colCells[y] = grid[y * W + x]!;
        if (colCells[y] === UNKNOWN) unk++;
      }
      if (unk === 0) continue;
      if (++work.n > work.limit) {
        work.over = true;
        return 'stuck';
      }
      if (!ls.solve(colCells, p.cols[x]!, colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colCells[y]) {
          grid[y * W + x] = colOut[y]!;
          rDirty[y] = 1;
          changed = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(p, grid) ? 'solved' : 'contradiction';
}

function verify(p: Puzzle, grid: Int8Array): boolean {
  const { W, H } = p;
  for (let y = 0; y < H; y++) {
    if (!lineMatches(grid, y * W, W, 1, p.rows[y]!)) return false;
  }
  for (let x = 0; x < W; x++) {
    if (!lineMatches(grid, x, H, W, p.cols[x]!)) return false;
  }
  return true;
}

function lineMatches(grid: Int8Array, start: number, len: number, step: number, clue: number[]): boolean {
  let bi = 0;
  let run = 0;
  for (let i = 0; i < len; i++) {
    if (grid[start + i * step] === FILLED) {
      run++;
    } else if (run > 0) {
      if (bi >= clue.length || clue[bi] !== run) return false;
      bi++;
      run = 0;
    }
  }
  if (run > 0) {
    if (bi >= clue.length || clue[bi] !== run) return false;
    bi++;
  }
  return bi === clue.length;
}

// First unknown cell of the line (row or column) with the fewest unknowns.
// Deterministic: rows before columns, lowest index wins ties.
function branchCell(p: Puzzle, grid: Int8Array): number {
  const { W, H } = p;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

// Probing to a fixed point: pass over every unknown cell in row-major order
// and try it both ways. A value that contradicts is ruled out (the other
// trial's propagated grid is kept); cells both trials agree on are fixed.
// Trials propagate from the single changed cell only, so each trial costs a
// few line solves instead of a whole fresh pass. Returns 'solved' |
// 'contradiction' | 'stuck' (a full pass moved nothing).
function probe(p: Puzzle, grid: Int8Array, ls: LineSolver, work: Work): Status {
  const { W, H } = p;
  for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (work.over) return 'stuck';
      const y = (cell / W) | 0;
      const x = cell % W;
      const trialA = grid.slice();
      trialA[cell] = FILLED;
      const drA = new Uint8Array(H);
      const dcA = new Uint8Array(W);
      drA[y] = 1;
      dcA[x] = 1;
      const sA = propagate(p, trialA, ls, work, drA, dcA);
      if (sA === 'solved') {
        grid.set(trialA);
        return 'solved';
      }
      const trialB = grid.slice();
      trialB[cell] = EMPTY;
      const drB = new Uint8Array(H);
      const dcB = new Uint8Array(W);
      drB[y] = 1;
      dcB[x] = 1;
      const sB = propagate(p, trialB, ls, work, drB, dcB);
      if (sB === 'solved') {
        grid.set(trialB);
        return 'solved';
      }
      if (sA === 'contradiction' && sB === 'contradiction') return 'contradiction';
      if (sA === 'contradiction') {
        grid.set(trialB);
        moved = true;
        continue;
      }
      if (sB === 'contradiction') {
        grid.set(trialA);
        moved = true;
        continue;
      }
      // Cells both trials agree on are fixed; re-propagate from those rows/cols.
      const rDirty = new Uint8Array(H);
      const cDirty = new Uint8Array(W);
      let any = false;
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] === UNKNOWN && trialA[i] !== UNKNOWN && trialA[i] === trialB[i]) {
          grid[i] = trialA[i]!;
          rDirty[(i / W) | 0] = 1;
          cDirty[i % W] = 1;
          any = true;
        }
      }
      if (any) {
        moved = true;
        const s = propagate(p, grid, ls, work, rDirty, cDirty);
        if (s === 'solved') return 'solved';
        if (s === 'contradiction' || work.over) return s === 'contradiction' ? 'contradiction' : 'stuck';
      }
    }
    if (!moved) return 'stuck';
  }
  return 'stuck';
}

// Depth-first search. At the root, probing runs to a fixed point first.
// Every node propagates from the single cell its parent changed, so a node
// costs a few line solves.
function dfs(
  p: Puzzle,
  grid: Int8Array,
  ls: LineSolver,
  work: Work,
  depth: number,
  rDirty?: Uint8Array,
  cDirty?: Uint8Array,
): boolean {
  const st = propagate(p, grid, ls, work, rDirty, cDirty);
  if (st === 'solved') return true;
  if (st === 'contradiction' || work.over) return false;
  if (depth === 0) {
    const pr = probe(p, grid, ls, work);
    if (pr === 'solved') return true;
    if (pr === 'contradiction' || work.over) return false;
    const s2 = propagate(p, grid, ls, work);
    if (s2 === 'solved') return true;
    if (s2 === 'contradiction' || work.over) return false;
  }
  const cell = branchCell(p, grid);
  if (cell < 0) return false;
  const y = (cell / p.W) | 0;
  const x = cell % p.W;
  for (const v of [FILLED, EMPTY]) {
    const next = grid.slice();
    next[cell] = v;
    const dr = new Uint8Array(p.H);
    const dc = new Uint8Array(p.W);
    dr[y] = 1;
    dc[x] = 1;
    if (dfs(p, next, ls, work, depth + 1, dr, dc)) {
      grid.set(next);
      return true;
    }
    if (work.over) return false;
  }
  return false;
}

// Work budget (counted line solves) by puzzle size. The small and medium
// puzzles solve well inside their budgets. The 60-70 puzzles are a
// different class: even the kit's reference search (probing at every node)
// spends 2,000,000 line solves on one without solving it, so a big puzzle
// gets a small bounded effort and a valid best-effort answer instead of
// eating the whole 60-second wall.
function budgetFor(area: number): number {
  if (area <= 600) return 500_000;
  if (area <= 1500) return 1_000_000;
  if (area <= 2600) return 2_000_000;
  return 150_000;
}

function solvePuzzle(p: Puzzle): Int8Array {
  let maxLen = Math.max(p.W, p.H);
  let maxBlocks = 0;
  for (const clue of [...p.rows, ...p.cols]) if (clue.length > maxBlocks) maxBlocks = clue.length;
  const ls = new LineSolver(maxLen, maxBlocks);
  const grid = new Int8Array(p.W * p.H);
  const work: Work = { n: 0, limit: budgetFor(p.W * p.H), over: false };
  dfs(p, grid, ls, work, 0);
  return grid;
}

function main(): void {
  const ids = readdirSync(INPUT).sort();
  for (const id of ids) {
    const puzzle = parsePuzzle(readFileSync(join(INPUT, id, 'puzzle.txt'), 'utf8'));
    const grid = solvePuzzle(puzzle);
    const lines: string[] = [];
    for (let y = 0; y < puzzle.H; y++) {
      let row = '';
      for (let x = 0; x < puzzle.W; x++) row += grid[y * puzzle.W + x] === FILLED ? '#' : '.';
      lines.push(row);
    }
    mkdirSync(join(OUTPUT, id), { recursive: true });
    writeFileSync(join(OUTPUT, id, 'solution.txt'), lines.join('\n') + '\n');
  }
}

main();
