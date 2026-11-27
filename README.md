# makefun-diff-fast

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/rinayesi3-lab/makefun-diff-fast/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/rinayesi3-lab/makefun-diff-fast/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

Entry for make.fun's [Diff two texts faster, 27 November 2026](https://make.fun/bounty/diff-speed-01-run-20261126) bounty.


A faster drop-in for makefun-diff 1.0.0's line patch, built for the make.fun bounty
"Diff two texts faster, 27 November 2026" (`diff-speed-01-run-20261126`).

`solve.js` exports `run(input)`, which returns exactly the string makefun-diff 1.0.0's `diffPatch`
returns for `{ old, new }`: same lines, same Myers greedy search with the same tie-break (the path
further into the old text, the deletion on a tie, no edge pruning), same hunks and the same `%`
markers. `main.ts` is the driver the harness runs: it reads `/input/cases.json`, answers every case
on its own and writes `/output/answers.json`.

## How it is faster

- Lines are interned once into integer ids, so the search compares ints, not strings.
- The common prefix and suffix are taken off first, as the reference does.
- The search keeps one row of furthest-x values in an `Int32Array`, plus one byte per cell saying
  whether that cell's edit was a deletion or an insertion. No path objects are allocated.
- The script is rebuilt by following those choice bytes back from the end, then replaying the path
  forward from the start (each step's x is its predecessor's, plus one for a deletion, then the
  snake). This gives exactly the path the reference's linked history would.
- Sentinels after both texts end the snake loop without bounds checks.
- Only the lines a hunk shows are written into the patch.

On the kit's practice set this uses about one third of the baseline's CPU time (net of node
start-up), with byte-identical answers.

## Testing

`node test/fuzz.ts <kit dir> <seeds> <small cases>` compares `solve.js` with the vendored reference
on full-size cases drawn by the kit's own generator from many seeds, and on many small random texts
built to hit tie-breaks, `\r`, missing final newlines, empty texts and hunk-merge edges. The test
needs the kit next to the repository and is not part of the entry.

## License

MIT (see LICENSE).
