// Independent check of the six cover proofs against the written outputs.
// Reads out/board.json, out/data.js and out/dossier.json from disk and
// re-derives every claim with none of lib/model.ts: the tables and
// constants come from data.js itself, the rows from board.json.
// Usage: node tools/verify-proofs.mjs [outdir]   (default: out)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] ?? 'out';
const board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8')).rows;
const dataText = readFileSync(join(out, 'data.js'), 'utf8');
const R = JSON.parse(dataText.replace(/^window\.RADAR=/, '').replace(/;\s*$/, ''));
const dossier = JSON.parse(readFileSync(join(out, 'dossier.json'), 'utf8'));

let failures = 0;
const line = (ok, label, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} — ${detail}`);
  if (!ok) failures += 1;
};

// P1: rows, ranks 1..n each once, unique slugs.
const n = board.length;
const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
const uniq = new Set(board.map((r) => r.slug)).size;
line(ranks.every((v, i) => v === i + 1) && uniq === n, 'P1 board shape', `${n} rows, ranks 1..${n} exact: ${ranks.every((v, i) => v === i + 1)}, unique slugs ${uniq}`);

// P2: accounting reconciles, and the board carries the ranked count.
const a = R.accounting;
line(
  a.ranked + a.has_token + a.set_aside.total === a.total && n === a.ranked &&
    a.set_aside.excluded_category + a.set_aside.versioned_name + a.set_aside.wrapped_staked_name + a.set_aside.exchange_prefix + a.set_aside.rankable_below_cut === a.set_aside.total,
  'P2 universe accounting',
  `${a.ranked} + ${a.has_token} + ${a.set_aside.total} = ${a.total}; set-aside reasons sum to ${a.set_aside.total}`,
);

// P3: implied value never rises as rank ascends (board order is rank order).
let sorted = true;
for (let i = 1; i < n; i++) if (board[i].implied_value_usd > board[i - 1].implied_value_usd) sorted = false;
line(sorted, 'P3 order', `non-increasing from $${board[0].implied_value_usd} (#1) to $${board[n - 1].implied_value_usd} (#${n})`);

// P4: re-derive every row from board.json inputs + data.js tables/constants.
const M = R.model;
const kept = R.validation.terms_kept;
function rederive(r) {
  const cat = r.category ?? 'Uncategorised';
  const peer = kept.includes('peer') ? (R.peer_by_category[cat] ?? R.peer_global) : R.peer_global;
  let size = 1;
  if (kept.includes('size')) size = Math.min(M.size_cap, Math.max(M.size_floor, Math.pow(r.tvl_usd / M.size_ref_usd, M.size_exponent)));
  const gpct = Math.min(M.growth_cap, Math.max(M.growth_floor, r.change_7d ?? 0));
  let gm = Math.min(M.growth_mult_cap, Math.max(M.growth_mult_floor, 1 + (gpct / 100) * M.growth_weight));
  if (!kept.includes('growth')) gm = 1;
  const age = r.model.age_days ?? M.unknown_age_days;
  let mm = M.maturity_floor + (Math.min(Math.max(age, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
  if (!kept.includes('maturity')) mm = 1;
  let od = R.odds_by_category[cat] ?? R.odds_global;
  od = Math.min(0.95, Math.max(0.05, od));
  return Math.max(1, Math.round(r.tvl_usd * peer * size * gm * mm * od));
}
// The same re-derivation without the final rounding: the drift the
// rounding absorbs, which a match count alone cannot show.
function rederiveRaw(r) {
  const cat = r.category ?? 'Uncategorised';
  const peer = kept.includes('peer') ? (R.peer_by_category[cat] ?? R.peer_global) : R.peer_global;
  let size = 1;
  if (kept.includes('size')) size = Math.min(M.size_cap, Math.max(M.size_floor, Math.pow(r.tvl_usd / M.size_ref_usd, M.size_exponent)));
  const gpct = Math.min(M.growth_cap, Math.max(M.growth_floor, r.change_7d ?? 0));
  let gm = Math.min(M.growth_mult_cap, Math.max(M.growth_mult_floor, 1 + (gpct / 100) * M.growth_weight));
  if (!kept.includes('growth')) gm = 1;
  const age = r.model.age_days ?? M.unknown_age_days;
  let mm = M.maturity_floor + (Math.min(Math.max(age, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
  if (!kept.includes('maturity')) mm = 1;
  let od = R.odds_by_category[cat] ?? R.odds_global;
  od = Math.min(0.95, Math.max(0.05, od));
  return r.tvl_usd * peer * size * gm * mm * od;
}
let matched = 0;
let maxDelta = 0;
for (const r of board) {
  if (rederive(r) === r.implied_value_usd) matched += 1;
  maxDelta = Math.max(maxDelta, Math.abs(rederiveRaw(r) - r.implied_value_usd));
}
line(matched === n, 'P4 re-derivation', `${matched}/${n} rows recompute to the nearest dollar`);
line(maxDelta <= 0.51, 'P4b max re-derivation delta', `largest pre-rounding drift $${maxDelta.toFixed(2)} across ${n} rows`);

// P5: ranges bracket, odds in [0.05, 0.95].
const bracketed = board.filter((r) => r.implied_low_usd <= r.implied_value_usd && r.implied_value_usd <= r.implied_high_usd).length;
const oddsOk = board.filter((r) => r.token_odds >= 0.05 && r.token_odds <= 0.95).length;
line(bracketed === n && oddsOk === n, 'P5 ranges and odds bounds', `bracketed ${bracketed}/${n}, odds in bounds ${oddsOk}/${n}`);

// P6: six steps each; $/hour = total gas / active hours at printed precision.
const six = board.filter((r) => r.farm_steps.length === 6).length;
const costOk = board.filter((r) => Math.abs(r.farm.total_gas_usd / r.farm.active_hours - r.farm.cost_per_hour_usd) <= 0.05).length;
line(six === n && costOk === n, 'P6 farm costing', `6 steps on ${six}/${n}, $/hour identity on ${costOk}/${n}`);

// The proof strings the program printed must carry the same counts,
// and the drift figure the program printed must equal the one
// recomputed here, to the cent.
const printed = R.proofs.join('\n');
const printedDrift = /largest pre-rounding drift on any row is \$(\d+\.\d{2})/.exec(R.proofs[3] ?? '');
line(
  printed.includes(`${matched} of ${n}`) && printedDrift !== null && printedDrift[1] === maxDelta.toFixed(2),
  'proof text agrees',
  `data.js proofs state ${matched} of ${n} re-derived, largest drift $${printedDrift ? printedDrift[1] : 'unprinted'} vs $${maxDelta.toFixed(2)} recomputed`,
);

// Dossier hygiene: text within its cap, no cut line, dashboard within caps.
const textBytes = Buffer.byteLength(dossier.text, 'utf8');
line(textBytes <= 65536 && !dossier.text.includes('[Cut at'), 'dossier text', `${textBytes} bytes, cut line present: ${dossier.text.includes('[Cut at')}`);

console.log(failures === 0 ? 'ALL CHECKS PASS' : `${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
