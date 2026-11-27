// Equivalence fuzz: our solve.js against the vendored makefun-diff 1.0.0 (the reference), on cases drawn by the
// kit's own generator from many seeds, and on small random texts built to hit the tie-breaks and edge cases.
// usage: node test/fuzz.ts <kit dir> <generated seeds> <small cases>
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const kit = resolve(process.argv[2] ?? '../diff-speed-01-run-20261126-kit');
const seeds = Number(process.argv[3] ?? 20);
const smalls = Number(process.argv[4] ?? 20000);
const imp = (p: string) => import(pathToFileURL(p).href);
const ref = (await imp(join(kit, 'baselines/makefun-diff/vendor/makefun-diff/index.js'))).diffPatch as (i: unknown) => string;
const mine = (await imp(resolve(import.meta.dirname, '../solve.js'))).run as (i: unknown) => string;
const { streamFor } = await imp(join(kit, 'program/generator/rng.ts'));
const { generate } = await imp(join(kit, 'program/generator/subject/diff-pairs.mjs'));

let tested = 0;
let bad = 0;
const check = (input: { old: string; new: string }, label: string) => {
  tested++;
  const a = ref(input);
  const b = mine(input);
  if (a !== b) {
    bad++;
    if (bad <= 5) console.log('MISMATCH', label, JSON.stringify(input).slice(0, 300));
  }
};

// 1. Generated cases, seeds unrelated to any drand round, every index class (CRLF, bare endings) covered.
for (let s = 0; s < seeds; s++) {
  const seed = createHash('sha256').update(`fuzz-${s}`).digest('hex');
  for (let i = 0; i < 4; i++) check(generate(streamFor(seed, 'case', i), i), `gen seed=${s} i=${i}`);
}
console.log('generated cases:', seeds * 4);

// 2. Small texts over a tiny alphabet, so equal-length scripts abound; random endings, \r, empty texts.
let st = 12345;
const rnd = (n: number) => {
  st ^= st << 13; st ^= st >>> 17; st ^= st << 5;
  return (st >>> 0) % n;
};
const alphabet = ['', 'a', 'b', 'c', '}', 'a\r', ' '];
const text = (len: number) => {
  const lines: string[] = [];
  for (let i = 0; i < len; i++) lines.push(alphabet[rnd(alphabet.length)]);
  let t = lines.join('\n');
  const e = rnd(3);
  if (e === 0 && len > 0) t += '\n';
  if (e === 1) t += '\n\n';
  return t;
};
const mutate = (t: string) => {
  const ls = t.split('\n');
  const n = rnd(6);
  for (let i = 0; i < n; i++) {
    const p = rnd(ls.length + 1);
    const op = rnd(3);
    if (op === 0) ls.splice(p, 1);
    else if (op === 1) ls.splice(p, 0, alphabet[rnd(alphabet.length)]);
    else if (p < ls.length) ls[p] = alphabet[rnd(alphabet.length)];
  }
  return ls.join('\n');
};
const fixed = [
  ['', ''], ['', 'a'], ['a', ''], ['a', 'a'], ['a', 'a\n'], ['a\n', 'a'], ['\n', ''], ['', '\n'], ['\n', '\n\n'],
  ['a\r\n', 'a\n'], ['x', 'y'], ['a\nb\nc', 'a\nb\nc\n'], ['a\nb', 'b\na'], ['\n\n\n', '\n'],
];
for (const [o, n] of fixed) check({ old: o, new: n }, 'fixed');
for (let i = 0; i < smalls; i++) {
  const o = text(rnd(40));
  const n = rnd(4) === 0 ? text(rnd(40)) : mutate(o);
  check({ old: o, new: n }, `small ${i}`);
}
// 3. Medium texts: long runs, far-apart changes, context and hunk-merge edges (gaps of 5, 6, 7 kept lines).
for (let i = 0; i < 300; i++) {
  const base = Array.from({ length: 50 + rnd(400) }, (_, j) => (rnd(5) === 0 ? '' : `l${rnd(30)}`));
  const nu = base.slice();
  for (let c = rnd(12); c > 0; c--) {
    const p = rnd(nu.length);
    if (rnd(2)) nu.splice(p, rnd(3)); else nu.splice(p, 0, `n${rnd(5)}`);
  }
  const gap = 5 + rnd(3);
  if (nu.length > 20) { nu[3] = 'X'; nu[3 + gap + 1] = 'Y'; }
  check({ old: base.join('\n') + (rnd(2) ? '\n' : ''), new: nu.join('\n') + (rnd(2) ? '\n' : '') }, `medium ${i}`);
}
console.log('tested', tested, 'mismatches', bad);
process.exitCode = bad === 0 ? 0 : 1;
