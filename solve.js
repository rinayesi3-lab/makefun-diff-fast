// makefun-diff-fast: a faster drop-in for makefun-diff 1.0.0's diffPatch (same rule, same output, byte for byte).
//
// How it differs from the reference, without changing a single answer:
// - lines are interned to integer ids once (one Map lookup per line), so every comparison is an int compare;
// - Myers's greedy search keeps the furthest-reaching x of each diagonal in an Int32Array instead of path objects,
//   with the reference's exact tie-break (the candidate further into the old text, the deletion on a tie), no edge
//   pruning, and no move past either text's end;
// - the history is the V row of each d (only the d + 1 diagonals of its parity), so the script is rebuilt by walking
//   back from the end point instead of keeping a linked list of components per path;
// - the patch is written only for the lines that hunks show.
//
// Lines: a text is cut after every "\n"; a last line with no "\n" is a line too, and never equals one that has it.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;
const NONE = -1073741824; // a diagonal with no path (positions are >= -1; NONE + 1 is still far below)

/**
 * Splits text into its lines' bodies (without "\n") and gives each line an id from `ids`; returns the bodies, the
 * id array and whether the last line lacks its newline.
 */
export function intern(text, ids, state) {
  const parts = text.split('\n');
  let count = parts.length - 1;
  const bare = parts[count] !== '';
  if (bare) count++;
  else parts.length = count;
  const out = new Int32Array(count);
  const last = bare ? count - 1 : count;
  let next = state.next;
  for (let i = 0; i < last; i++) {
    const s = parts[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = next++;
      ids.set(s, id);
    }
    out[i] = id;
  }
  if (bare) {
    // A key no newline-ended line can have: line bodies never hold "\n".
    const key = parts[last] + '\n';
    let id = ids.get(key);
    if (id === undefined) {
      id = next++;
      ids.set(key, id);
    }
    out[last] = id;
  }
  state.next = next;
  return { parts, ids: out, bare };
}

/**
 * Myers's greedy search over a[a0..a1) and b[b0..b1) with the reference's rule; marks in `keepA` (an Int8Array over
 * the old lines) and `keepB` every kept line of the middle.
 *
 * V[k] is the furthest old position (the last old line consumed, -1 for none) of a path with d edits on diagonal
 * k = x - y, NONE for no path. A deletion from k - 1 is a candidate only while it stays inside the old text, an
 * insertion from k + 1 only while it stays inside the new one; the one further into the old text wins and the
 * deletion wins a tie, exactly as makefun-diff 1.0.0 picks. Every row's diagonals are written, so a row only ever
 * reads the row before it.
 */
/**
 * One row d of the search, in place: V[o + k] is the furthest x on diagonal k (V[o + k - 1] and V[o + k + 1] still
 * hold row d - 1's, since a row only writes its own parity), and C[c + j] records for cell j (k = -d + 2j) whether its
 * edit was a deletion (1, from k - 1) or an insertion (0, from k + 1). Returns the cell that reached both ends, or -1.
 * NONE is far below -1, so a missing path loses every comparison.
 */
function row(V, o, C, c, d, A, B, N, M, lastX, endDiag) {
  for (let k = -d, j = 0; k <= d; k += 2, j++) {
    const rem = V[o + k - 1] + 1;
    const add = V[o + k + 1];
    const byDel = rem < N ? rem : NONE;
    const byIns = add - k < M ? add : NONE;
    let xp;
    if (byDel >= byIns) {
      xp = byDel;
      C[c + j] = 1;
    } else {
      xp = byIns;
    }
    if (xp < -1) {
      V[o + k] = NONE;
      continue;
    }
    if (A[xp + 1] === B[xp - k + 1]) xp = slide(A, B, xp, k);
    V[o + k] = xp;
    if (xp === lastX && k === endDiag) return j;
  }
  return -1;
}

/** The furthest x from x along diagonal k over lines equal in both (the sentinels stop it at either end). */
function slide(A, B, x, k) {
  let y = x - k;
  while (A[x + 1] === B[y + 1]) {
    x++;
    y++;
  }
  return x;
}

/**
 * Myers's greedy search over a[a0..a1) and b[b0..b1) with makefun-diff 1.0.0's rule; marks in `keepA` and `keepB`
 * every kept line of the middle.
 *
 * A deletion from diagonal k - 1 is a candidate only while it stays inside the old text, an insertion from k + 1
 * only while it stays inside the new one; the one further into the old text wins and the deletion wins a tie. Only
 * each cell's choice is kept: the script is the chain of choices back from the end, and replaying it forward from
 * the start (each step's x is its predecessor's, one more for a deletion, then the snake) rebuilds the very path.
 */
export function search(Ain, a0, a1, Bin, b0, b1, keepA, keepB) {
  const N = a1 - a0;
  const M = b1 - b0;
  if (N === 0 || M === 0) return;
  // The middles, each with one sentinel after it that equals nothing in the other text (ids are >= 0).
  const A = new Int32Array(N + 1);
  A.set(Ain.subarray(a0, a1));
  A[N] = -1;
  const B = new Int32Array(M + 1);
  B.set(Bin.subarray(b0, b1));
  B[M] = -3;
  const max = N + M;
  const lastX = N - 1;
  const endDiag = N - M;
  const o = max + 1;
  const V = new Int32Array(2 * max + 3).fill(NONE);
  let cap = Math.min(1 << 24, ((max + 1) * (max + 2)) / 2 + 1);
  let C = new Uint8Array(cap);
  const rowStart = new Int32Array(max + 2);

  let x = slide(A, B, -1, 0);
  V[o] = x;
  let endD = -1;
  let endJ = 0;
  if (x === lastX && endDiag === 0) endD = 0;
  else {
    let top = 1;
    for (let d = 1; d <= max; d++) {
      if (top + d + 1 > cap) {
        while (cap < top + d + 1) cap *= 2;
        const c2 = new Uint8Array(cap);
        c2.set(C.subarray(0, top));
        C = c2;
      }
      rowStart[d] = top;
      const hit = row(V, o, C, top, d, A, B, N, M, lastX, endDiag);
      if (hit >= 0) {
        endD = d;
        endJ = hit;
        break;
      }
      top += d + 1;
    }
  }
  if (endD < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // The choices back from the end: a deletion came from cell j - 1 of the row before, an insertion from cell j.
  const del = new Uint8Array(endD + 1);
  for (let d = endD, j = endJ; d > 0; d--) {
    const isDel = C[rowStart[d] + j];
    del[d] = isDel;
    if (isDel === 1) j--;
  }
  // Replay forward, marking every snake's kept lines.
  for (let t = 0; t <= x; t++) {
    keepA[a0 + t] = 1;
    keepB[b0 + t] = 1;
  }
  let k = 0;
  for (let d = 1; d <= endD; d++) {
    if (del[d] === 1) {
      x++;
      k++;
    } else k--;
    let y = x - k;
    while (A[x + 1] === B[y + 1]) {
      x++;
      y++;
      keepA[a0 + x] = 1;
      keepB[b0 + y] = 1;
    }
  }
}

function line(op, s, bareLast, isLast) {
  return bareLast && isLast ? op + s + '\n%\n' : op + s + '\n';
}

/** make.fun's own patch of input.old into input.new, as makefun-diff 1.0.0 writes it. */
export function diffPatch(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const map = new Map();
  const state = { next: 0 };
  const ta = intern(input.old, map, state);
  const tb = intern(input.new, map, state);
  const A = ta.ids;
  const B = tb.ids;
  const n = A.length;
  const m = B.length;
  const pa = ta.parts;
  const pb = tb.parts;

  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  const keepA = new Int8Array(n);
  const keepB = new Int8Array(m);
  keepA.fill(1, 0, prefix);
  keepB.fill(1, 0, prefix);
  keepA.fill(1, n - suffix, n);
  keepB.fill(1, m - suffix, m);
  search(A, prefix, n - suffix, B, prefix, m - suffix, keepA, keepB);

  // Change runs: walk both texts in step; kept lines advance both, a run is the stretch until the next kept pair.
  // co/cp: start of each run in old/new; cd/ci: its deletions/insertions.
  const co = [];
  const cp = [];
  const cd = [];
  const ci = [];
  let deleted = 0;
  let inserted = 0;
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && keepA[i] === 1 && keepB[j] === 1) {
      i++;
      j++;
      continue;
    }
    const si = i;
    const sj = j;
    while (i < n && keepA[i] === 0) i++;
    while (j < m && keepB[j] === 0) j++;
    co.push(si);
    cp.push(sj);
    cd.push(i - si);
    ci.push(j - sj);
    deleted += i - si;
    inserted += j - sj;
  }

  const runs = co.length;
  // Hunks: runs at most 2 * CONTEXT kept lines apart share one.
  const hs = [];
  const he = [];
  for (let r = 0; r < runs; r++) {
    if (r > 0 && co[r] - (co[r - 1] + cd[r - 1]) <= 2 * CONTEXT) he[he.length - 1] = r;
    else {
      hs.push(r);
      he.push(r);
    }
  }
  const aBare = ta.bare;
  const bBare = tb.bare;
  let out = FORMAT + ' old=' + n + ' new=' + m + ' hunks=' + hs.length + ' deleted=' + deleted + ' inserted=' + inserted + '\n';
  const parts = [out];
  for (let h = 0; h < hs.length; h++) {
    const f = hs[h];
    const l = he[h];
    const oldStart = co[f] > CONTEXT ? co[f] - CONTEXT : 0;
    const newStart = cp[f] - (co[f] - oldStart);
    const tail = n - (co[l] + cd[l]);
    const after = tail < CONTEXT ? tail : CONTEXT;
    const oldEnd = co[l] + cd[l] + after;
    const newEnd = cp[l] + ci[l] + after;
    let s = '@ ' + (oldStart + 1) + ' ' + (oldEnd - oldStart) + ' ' + (newStart + 1) + ' ' + (newEnd - newStart) + '\n';
    let at = oldStart;
    for (let r = f; r <= l; r++) {
      const o = co[r];
      for (; at < o; at++) s += line('=', pa[at], aBare, at === n - 1);
      const de = o + cd[r];
      for (let x = o; x < de; x++) s += line('-', pa[x], aBare, x === n - 1);
      const p = cp[r];
      const ie = p + ci[r];
      for (let y = p; y < ie; y++) s += line('+', pb[y], bBare, y === m - 1);
      at = de;
    }
    for (; at < oldEnd; at++) s += line('=', pa[at], aBare, at === n - 1);
    parts.push(s);
  }
  return parts.join('');
}

/** The entry's answer for one case's input: makefun-diff 1.0.0's patch. */
export function run(input) {
  return diffPatch(input);
}
