# R8 NOTES — "How this board is built" summary block shipped (2026-11-30, NOT pushed/submitted)

Base: R7 commit 912b055 (Gate G2 exception recorded in BASELINE.md: R7 contains R5's full content plus calibration and the odds table, and beat R5 in a blind duel 2–0). One axis only (§J): the judge-facing summary block R7 documented as not fitting (needed ~450 B, margin was 80 B). Model, data and numbers FROZEN — board.json byte-identical to R7 (md5 585278c977f53d7bf54272f0c7d55ca3), data.js byte-identical, totals $1,272,502,249, checksum 963db3f6637a, per-row implied/ranks/odds/verdicts/ranges 198/198 identical. Full record in TEST_LOG.md §19.

## The block
- Placed on the board view in index.html, directly after the board footer paragraph and before the evidence panels, reusing the page's own panel style (class "ep how"; its h3 uses the existing .ep h3 rule — no new CSS rule was needed beyond an inline margin reset on the paragraph).
- Text (every number already printed elsewhere on the board — KPI cards, validation strip, integrity strip, accounting bar, board footer):
  "How this board is built — One formula prices every row: implied value = TVL × fitted multiple × token odds — the multiple fits peer, growth and maturity terms (size tested, dropped). Scored on held-out data twice: walk-forward MdAPE 89.5% (n=29) and leave-one-out 89.6% (n=95); odds Brier 0.2515 vs a 0.2814 base rate on a held-out time-split. All 758 snapshot protocols are accounted above: 198 ranked, 416 with a token, 144 set aside. Read a row by its implied value, the calibrated P25–P75 band under it, and the verdict chip — a farm plan costed in net dollars and dollars per hour."
- Cost: +650 B (index.html 3,460 → 4,110 B; index.html ships unminified).
- Frame 1 does NOT change: the block sits below the full 198-row table, far under the 900px fold. Pixel proof below — the shipped screenshots are R7's, untouched.

## Funding ledger (all behaviour-preserving; measured on minified output via the byte-exact bun --minify pipeline)
Additions: summary block +650 B. Reductions: −811 B. Net dashboard: 63,920 → 63,759 B (margin to the 64,000 cap: 80 → 241 B).

### app.js 23,389 → 23,157 (−232 B; stepwise-measured, the three changes reconstruct the final source exactly)
- ok() helper (−84 B): the integrity strip's seven '<span><b>OK</b> …</span>' wrappers are now one function called seven times; the one FAIL branch is untouched.
- fill() helper (−73 B): the category and chain <option> loops, identical except target select and array, are now one helper called twice, in the same order.
- route() toggle loop (−75 B): the four section show/hide toggles (wb/wd/wl/wm, same order) are now one loop over id/view pairs.

### app.css 7,643 → 7,064 (−579 B): declaration regrouping, R7's technique extended
Identical declarations stated once for a selector group instead of repeated per rule, each group placed at its earliest member's position:
- color:var(--muted) — 21 declarations → 1 group rule (22 selectors, anchored on the existing .muted rule's position).
- font-family:var(--mono) — 19 declarations → 2 (one group rule; .formula keeps its own, untouched).
- white-space:nowrap — 8 declarations → 1 group rule.
- text-transform:uppercase — 5 declarations → 1 group rule.
- Proof: the multiset of distinct (property, value) pairs is IDENTICAL old vs new (178 = 178; no pair added, none removed — only repetition counts dropped). Plus pixel proof below.

## Gates (all measured on the final tree)
- Determinism: two runs of `MAKEFUN_OUTPUT_DIR=<dir> node main.ts --input ../kit/token-radar-01-kit/input/snapshot.json` (out/ vs /tmp/r8out2) byte-identical (diff -r).
- board.json md5 585278c977f53d7bf54272f0c7d55ca3 (R7-identical); data.js byte-identical; accounting.md regenerated identical (29,428 B); checksum 963db3f6637a; totals $1,272,502,249.
- verify-proofs extended with E8 (shipped index.html + dossier text must carry the block's heading): ALL CHECKS PASS (24/24, incl. E7 and E8).
- Caps: out/dashboard 63,759 B ≤ 64,000 (margin 241 B); dossier text 64,102 B ≤ 65,536 (margin 1,434 B); dossier 1,358,944 B (md5 88e04e9bc6730f2822415dd73c5d62a3) ≤ 1.5 MiB.
- CDP behaviour dump (headless Chrome, full interaction sweep — verdict tabs, sliders 10%/5%, horizon, plan size, category/chain filters, sorts, search, detail, live, method, roundtrip) old vs new: IDENTICAL except one line — the summary block's text, absent in R7, present in R8. Counts on the final build: 31/68/99 at the 10% default; 8/23/167 at 5%; Dexs filter = 21 of 198 rows; "OK 198/198" in the integrity strip (re-derived count rc === 198 in the dump's ig line).
- Screenshots: fresh captures of the new build pixel-compared with R7's shipped renders — detail and Method IDENTICAL (0 differing pixels); board frame 1 identical except 24 pixels, all inside the scrollbar track (x 1428–1436, y 85–89): the thumb moved because the page grew by the block below the fold. Frame 1 content unchanged, so per the brief the shipped screenshots/ files are R7's untouched (sizes stay 343,891 / 300,348 / 325,283 B, inside the 300–350 KB band).

## adu.py duels (glm-5.3-flash, blind, order-swapped; R7's window rules + SECTION 7 SUMMARY window centred on the first 'How this board is built', absent in R5/R7 — a true property, marked; excerpts R8 17,419 · R7 15,651 · R5 13,183 chars; archived in ../research/adu-r8/)
Provenance: R7 dossier md5 a8dbc4a2… (matches TEST_LOG §18); R5 dossier regenerated from git b8b4d35, md5 f92258f6… (matches §16).
- **R8 vs R7: R8 WINS 2–0.** Both runs name the summary panel as the deciding difference; run 2: "B delivers the same verifiable substance plus an accurate, checkable on-page explanation — better completeness and clarity at no demonstrable cost."
- **R8 vs R5: R8 WINS 2–0.** Decided by the calibration section (inherited from R6/R7) plus the summary block: "its board carries a 'How this board is built' summary stating the formula and headline scores" (run 1); "B's summary window carries the 'How this board is built' epilogue (absent in A) restating the formula and scores" (run 2).

## Watch items for bundle/submit
- Dashboard margin is now 241 B — still thin; any further dashboard edit must re-check the 64,000 cap.
- Dossier shrank slightly vs R7 (1,359,103 → 1,358,944 B) because the trims outweighed the block; dossier text likewise 64,263 → 64,102 B.
- Uncommitted working tree: dashboard/*, tools/dashboard-src/*, tools/verify-proofs.mjs, TEST_LOG.md, R8_NOTES.md (out/ regenerated). Nothing pushed, bundled or submitted; the site's account-reputation cap still gates any submit.
