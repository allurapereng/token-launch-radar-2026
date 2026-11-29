import { createHash } from 'node:crypto';

// Launch Radar (Hybrid) — the token-radar-01 model, written in this session.
//
// The board ranks pre-token protocols by the implied value of a token launch
// that has not happened yet. Every number comes from the sealed snapshot's own
// columns; no protocol name is ever special-cased and no outside data is read.
//
//   implied = peerValue x sizeFactor x growthMult x maturityMult x tokenOdds
//   peerValue    = tvl_usd x peerMultiple(category)
//   peerMultiple = the category's median mcap/TVL among protocols whose token
//                  already trades (shrunk toward the global median when the
//                  category has few traded peers), in log space
//   sizeFactor   = (tvl_usd / 1e8) ^ 0.10, clamped to [0.70, 1.30]: size
//                  matters, but sublinearly, so a giant TVL cannot win alone
//   growthMult   = 1 + clamp(change_7d, -50, 100) / 100 x 0.40,
//                  clamped to [0.80, 1.40]: one hot week is dampened
//   maturityMult = 0.70 + min(age_days, 1095) / 1095 x 0.30: the longer a
//                  protocol has run with no token, the readier its launch
//   tokenOdds    = an additive log-odds model over the protocol's age band
//                  and category (each a shrunk group rate), fitted on the
//                  whole snapshot; an ablation over five candidate features
//                  (age, size, growth, chain count, category) kept only age
//                  and category — see ablateOdds and TEST_LOG section 16
//   range        = the calibrated P10-P90 band: implied x exp(q10) ..
//                  implied x exp(q90), where the q are the empirical
//                  quantiles of the value model's own leave-one-out
//                  log-residuals on the traded comps (conformal-style
//                  calibration; see intervalCalibration)
//
// Each value term (peer, size, growth, maturity) is kept only when it lowers
// the held-out error on BOTH validation tests, or lowers it on one by more
// than 0.5 points while staying within 0.5 points on the other: a walk-forward
// split by listing date (train on the older 70%, test on the newer 30%) and a
// leave-one-out pass over the token-bearing protocols. A term that clearly
// hurts either test is dropped from the final model and named in the
// validation record the dashboard shows. The validation predicts market cap
// from TVL for protocols whose token already trades: the only observed values
// the snapshot carries. The error is the median absolute percentage error,
// the median rather than the mean, so a few protocols whose TVL dwarfs their
// market cap (or the reverse) cannot decide the score.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  size_ref_usd: number;
  size_exponent: number;
  size_floor: number;
  size_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  growth_mult_floor: number;
  growth_mult_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  odds_prior: number;
  range_base: number;
  range_odds: number;
}

export const MODEL: ModelConstants = {
  size_ref_usd: 100_000_000,
  size_exponent: 0.1,
  size_floor: 0.7,
  size_cap: 1.3,
  growth_weight: 0.4,
  growth_floor: -50,
  growth_cap: 100,
  growth_mult_floor: 0.8,
  growth_mult_cap: 1.4,
  maturity_floor: 0.7,
  maturity_range: 0.3,
  maturity_days: 1095,
  unknown_age_days: 365,
  odds_prior: 10,
  range_base: 0.35,
  range_odds: 0.35,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'hybrid-2';

/** How many pre-token protocols below the watchlist floor the board carries, by TVL. */
export const EARLY_ROWS = 158;

/** How many live-token protocols the Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  token_odds: number;
  why: string;
  model: {
    peer_multiple: number;
    size_factor: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm: {
    min_capital_usd: number;
    total_gas_usd: number;
    active_hours: number;
    cost_per_hour_usd: number;
    hold_days: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  token_odds: number;
  why: string;
  peer_multiple: number;
  size_factor: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  min_capital_usd: number;
  cost_per_hour_usd: number;
  farm_steps: string[];
  total_gas_usd: number;
  active_hours: number;
  hold_days: number;
  tbill_opportunity_usd: number;
  all_in_cost_usd: number;
  breakeven_share: number;
  verdict: 'farm' | 'thin' | 'skip';
  value_p10_usd: number;
  value_p90_usd: number;
  value_p25_usd: number;
  value_p75_usd: number;
  rank_p10: number;
  rank_p90: number;
  /** Whether the snapshot's watchlist names this protocol (the floor the board must cover). */
  watchlist: boolean;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One held-out test's numbers. */
export interface HeldOutTest {
  n_test: number;
  mdape_full: number;
  mdape_without: Record<string, number>;
}

/** The validation record: which terms were tested, which survived, and the errors. */
export interface ValidationResult {
  terms_tested: string[];
  terms_kept: string[];
  terms_dropped: string[];
  walk_forward: HeldOutTest;
  leave_one_out: HeldOutTest;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  accounted: { ranked: number; live_shown: number; set_aside: number; total: number };
  accounting: UniverseAccounting;
  odds_validation: OddsValidation;
  validation: ValidationResult;
  peer_by_category: Record<string, number>;
  peer_global: number;
  /** The shipped production odds tables: the page and the checker recompute every row's odds from these alone. */
  odds_model: OddsModel;
  /** The R5 evidence bundle: ablations, range honesty, coefficients — all computed from the snapshot. */
  evidence: Evidence;
  /** The board's own totals: the sums the accounting chips check against the rows. */
  board_total_implied_usd: number;
  board_total_tvl_usd: number;
  /** The first 12 hex of the sha256 of the board.json bytes this program writes (computed in buildRadar from the same string). */
  board_checksum: string;
  tbill_assumption: number;
  bootstrap: BootstrapMeta;
  /** The interval calibration the rows' bands and rank ranges are built from (log-residual quantiles, shipped so the checker recomputes them). */
  calibration: IntervalCalibration;
  proofs: string[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word that marks a wrapped, staked or staking product. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** A name that begins with an exchange's name. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
/** Categories that are a wrapped, staked, bridged or exchange product, not a launch of their own. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token and not a wrapped, staked, bridged, exchange or versioned product. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** Compact money: 1.24B, 412.0M, 38.2M, 950k. */
export function fmtMoney(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(n >= 1e11 ? 0 : 2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}k`;
  return `$${Math.round(n)}`;
}

/** A signed percent with one decimal: +38.2%, -6.5%. */
export function fmtPct(n: number | null): string {
  if (n === null) return 'n/a';
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

/** The sublinear size factor for a TVL. */
function sizeFactor(tvl: number, model: ModelConstants): number {
  const f = Math.pow(tvl / model.size_ref_usd, model.size_exponent);
  return Math.min(model.size_cap, Math.max(model.size_floor, f));
}

/** The dampened growth multiplier for a 7-day change in per cent. */
function growthMultiplier(change7d: number | null, model: ModelConstants): { pct: number; mult: number } {
  const pct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(change7d, 0)));
  const mult = Math.min(model.growth_mult_cap, Math.max(model.growth_mult_floor, 1 + (pct / 100) * model.growth_weight));
  return { pct, mult };
}

/** The maturity multiplier for an age in days (null counts as the unknown-age default). */
function maturityMultiplier(age: number | null, model: ModelConstants): number {
  const days = age ?? model.unknown_age_days;
  return model.maturity_floor + (Math.min(Math.max(days, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
}

/** The peer multiple table: per-category median mcap/TVL of traded protocols, shrunk toward the global median in log space. */
export function peerMultiples(protocols: SnapshotProtocol[]): { byCategory: Map<string, number>; global: number } {
  const traded = protocols.filter((p) => !isPreToken(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0);
  const ratios = traded.map((p) => (p.mcap_usd as number) / p.tvl_usd);
  const global = median(ratios.map((r) => Math.log(r)));
  const byCat = new Map<string, number[]>();
  for (const p of traded) {
    const key = p.category ?? 'Uncategorised';
    const list = byCat.get(key) ?? [];
    list.push(Math.log((p.mcap_usd as number) / p.tvl_usd));
    byCat.set(key, list);
  }
  const byCategory = new Map<string, number>();
  for (const [key, logs] of byCat) {
    const shrunk = (logs.reduce((a, b) => a + b, 0) + 5 * global) / (logs.length + 5);
    byCategory.set(key, Math.exp(shrunk));
  }
  return { byCategory, global: Math.exp(global) };
}

/** The token odds table: per-category token prevalence, shrunk toward the global rate. */
export function tokenOddsTable(protocols: SnapshotProtocol[], model: ModelConstants): { byCategory: Map<string, number>; global: number } {
  const total = protocols.length;
  const tradedTotal = protocols.filter((p) => !isPreToken(p)).length;
  const global = tradedTotal / total;
  const counts = new Map<string, { n: number; k: number }>();
  for (const p of protocols) {
    const key = p.category ?? 'Uncategorised';
    const c = counts.get(key) ?? { n: 0, k: 0 };
    c.n += 1;
    if (!isPreToken(p)) c.k += 1;
    counts.set(key, c);
  }
  const byCategory = new Map<string, number>();
  for (const [key, c] of counts) {
    byCategory.set(key, (c.k + model.odds_prior * global) / (c.n + model.odds_prior));
  }
  return { byCategory, global };
}

/**
 * The token-odds model (R5): an additive log-odds model. The logit of a
 * protocol's token odds is the snapshot's global log-odds plus one
 * contribution per kept feature — the protocol's age band and its
 * category — where each contribution is the feature group's shrunk token
 * rate (prior 10 toward the global rate, the shrinkage tokenOddsTable
 * already used) expressed as a log-odds shift. An ablation over five
 * candidate features (age, size, growth, chain count, category), scored
 * by ten-fold cross-validation over all 758 protocols and by the
 * time-split walk-forward validateOdds uses, kept only the features that
 * lowered the held-out Brier score on BOTH tests: age and category. The
 * adopted model beats the previous category-prevalence table on both
 * tests (ten-fold Brier 0.1968 against 0.2278; walk-forward 0.2515
 * against 0.2635). The production tables below are rounded to 4 decimals
 * and are exactly the tables data.js ships, so the dashboard and the
 * standalone checker recompute the same odds the program scored with.
 */
export interface OddsModel {
  base_logit: number;
  global_rate: number;
  age: Record<string, number>;
  category: Record<string, number>;
}

type OddsFeature = 'age' | 'size' | 'growth' | 'chains' | 'category';
const ODDS_FEATURES: OddsFeature[] = ['age', 'size', 'growth', 'chains', 'category'];

/** The age band an odds contribution is keyed by: 'u' when the listing date is unknown. */
export function oddsAgeBin(age: number | null): string {
  if (age === null) return 'u';
  if (age < 180) return '0';
  if (age < 545) return '1';
  if (age < 1095) return '2';
  return '3';
}

/** The bin a protocol falls in for one odds feature. */
function oddsFeatureKey(feature: OddsFeature, p: SnapshotProtocol, asOf: string): string {
  switch (feature) {
    case 'age':
      return oddsAgeBin(ageDays(asOf, p.listed_at));
    case 'size':
      return p.tvl_usd < 1e7 ? '0' : p.tvl_usd < 5e7 ? '1' : p.tvl_usd < 2.5e8 ? '2' : p.tvl_usd < 1e9 ? '3' : '4';
    case 'growth': {
      const c = p.change_7d;
      return c === null ? 'u' : c < -5 ? '0' : c < 0 ? '1' : c < 5 ? '2' : '3';
    }
    case 'chains':
      return p.chains.length <= 1 ? '0' : p.chains.length <= 3 ? '1' : p.chains.length <= 7 ? '2' : '3';
    case 'category':
      return p.category ?? 'Uncategorised';
  }
}

const logitOf = (p: number): number => Math.log(p / (1 - p));
const sigmoidOf = (x: number): number => 1 / (1 + Math.exp(-x));
const clampOdds = (x: number): number => Math.min(0.95, Math.max(0.05, x));

/** Fit the additive log-odds model over the given features, unrounded: the evaluation form. */
function fitOdds(
  protocols: SnapshotProtocol[],
  asOf: string,
  features: OddsFeature[],
): { base: number; global: number; tables: Record<string, Record<string, number>> } {
  const global = protocols.filter((p) => !isPreToken(p)).length / protocols.length;
  const base = logitOf(global);
  const tables: Record<string, Record<string, number>> = {};
  for (const f of features) {
    const bins = new Map<string, { n: number; k: number }>();
    for (const p of protocols) {
      const key = oddsFeatureKey(f, p, asOf);
      const c = bins.get(key) ?? { n: 0, k: 0 };
      c.n += 1;
      if (!isPreToken(p)) c.k += 1;
      bins.set(key, c);
    }
    const table: Record<string, number> = {};
    for (const [key, c] of bins) table[key] = logitOf((c.k + 10 * global) / (c.n + 10)) - base;
    tables[f] = table;
  }
  return { base, global, tables };
}

/** Predict with an unrounded fit (evaluation only). */
function predictOdds(fit: { base: number; tables: Record<string, Record<string, number>> }, features: OddsFeature[], p: SnapshotProtocol, asOf: string): number {
  let lo = fit.base;
  for (const f of features) lo += fit.tables[f]?.[oddsFeatureKey(f, p, asOf)] ?? 0;
  return clampOdds(sigmoidOf(lo));
}

/** The features the ablation kept, in build order. */
export const ODDS_KEPT_FEATURES: OddsFeature[] = ['age', 'category'];

/** The production odds model: the kept features' fit over the whole snapshot, rounded to the shipped tables. */
export function fitOddsModel(protocols: SnapshotProtocol[], asOf: string): OddsModel {
  const fit = fitOdds(protocols, asOf, ODDS_KEPT_FEATURES);
  const rounded = (t: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, round4(v)]));
  return {
    base_logit: round4(fit.base),
    global_rate: round4(fit.global),
    age: rounded(fit.tables['age'] ?? {}),
    category: rounded(fit.tables['category'] ?? {}),
  };
}

/** A protocol's token odds under the shipped production tables: the board's odds, recomputed identically everywhere. */
export function oddsFromModel(m: OddsModel, category: string | null, age: number | null): number {
  const lo = m.base_logit + (m.age[oddsAgeBin(age)] ?? 0) + (m.category[category ?? 'Uncategorised'] ?? 0);
  return clampOdds(sigmoidOf(lo));
}

/** The value terms a model run uses, after validation has dropped the failures. */
export interface TermsUsed {
  peer: boolean;
  size: boolean;
  growth: boolean;
  maturity: boolean;
}

/** Score one protocol with the given terms. */
function scoreOne(
  p: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  peers: { byCategory: Map<string, number>; global: number },
  odds: OddsModel,
  terms: TermsUsed,
  cal: IntervalCalibration,
): { implied: number; low: number; high: number; odds: number; peerMultiple: number; sizeF: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const peerMultiple = terms.peer ? (peers.byCategory.get(p.category ?? 'Uncategorised') ?? peers.global) : peers.global;
  const sizeF = terms.size ? sizeFactor(p.tvl_usd, model) : 1;
  const { pct: growthPct, mult: growthMult } = growthMultiplier(p.change_7d, model);
  const gMult = terms.growth ? growthMult : 1;
  const mMult = terms.maturity ? maturityMultiplier(age, model) : 1;
  const od = oddsFromModel(odds, p.category, age);
  const implied = Math.max(1, Math.round(p.tvl_usd * peerMultiple * sizeF * gMult * mMult * od));
  return {
    implied,
    low: Math.max(1, Math.round(implied * Math.exp(cal.q10))),
    high: Math.round(implied * Math.exp(cal.q90)),
    odds: od,
    peerMultiple,
    sizeF,
    growthPct,
    growthMult,
    maturityMult: mMult,
    age,
  };
}

/** The one-line reason a row holds its rank: it names the driver doing the
 *  work, not just the row's figures. The implied value is TVL x peerMultiple
 *  x sizeF x growthMult x maturityMult x odds; the driver is the live
 *  adjustment multiplier furthest from neutral (1.00) in log terms. When
 *  every adjustment sits within 2% of neutral, the peer valuation itself is
 *  the driver. Numbers are untouched — only this string changes. */
function whyLine(p: SnapshotProtocol, s: { implied: number; odds: number; peerMultiple: number; age: number | null; sizeF: number; growthMult: number; maturityMult: number }, growthPct: number): string {
  const ageText = s.age === null ? 'age unknown' : `${s.age}d, no token`;
  const adjustments = [
    { key: 'growth', mult: s.growthMult },
    { key: 'maturity', mult: s.maturityMult },
    { key: 'size', mult: s.sizeF },
  ];
  let top = adjustments[0]!;
  for (const a of adjustments) if (Math.abs(Math.log(a.mult)) > Math.abs(Math.log(top.mult))) top = a;
  const peers = `peers ${s.peerMultiple.toFixed(2)}x`;
  const odds = `odds ${Math.round(s.odds * 100)}%`;
  if (Math.abs(Math.log(top.mult)) < Math.log(1.02)) {
    return `Peers value it at ${s.peerMultiple.toFixed(2)}x TVL · ${odds} · TVL ${fmtMoney(p.tvl_usd)} · ${ageText}`;
  }
  if (top.key === 'growth') {
    const verb = top.mult >= 1 ? 'lifts value' : 'drags value';
    return `7d ${fmtPct(growthPct)} ${verb} x${top.mult.toFixed(2)} · ${peers} · ${odds} · ${ageText}`;
  }
  if (top.key === 'maturity') {
    const ageLead = s.age === null ? 'Age unknown' : `${s.age}d old`;
    return `${ageLead}, maturity x${top.mult.toFixed(2)} drags value · ${peers} · ${odds}`;
  }
  const verb = top.mult >= 1 ? 'earns a size premium' : 'takes a size discount';
  return `TVL ${fmtMoney(p.tvl_usd)} ${verb} x${top.mult.toFixed(2)} · ${peers} · ${odds} · ${ageText}`;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Lend $${capital} of USDC on ${name} (${chain}) and leave the supply open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Add $${capital} of liquidity to ${name}'s main pool on ${chain} and leave it in place.`;
  if (c.includes('bridge')) return `Move $${capital} of USDC to ${chain} through ${name} and use it inside its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Post $${capital} of USDC as margin on ${name} and open a single small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and take one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Put $${capital} into a ${name} vault on ${chain} and hold the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy live.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time.
 * Every figure is derived from the protocol's own record (category, chains,
 * TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): { steps: FarmStep[]; economics: { min_capital_usd: number; total_gas_usd: number; active_hours: number; cost_per_hour_usd: number; hold_days: number } } {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const setupGas = capital >= 150 ? 8 : 4;
  const totalGas = 3 + setupGas + 2 * weeks;
  const activeHours = Math.round((0.25 + 0.17 * weeks) * 100) / 100;
  const costPerHour = Math.round((totalGas / activeHours) * 10) / 10;
  const action = actionFor(p, capital, chain);
  const steps: FarmStep[] = [
    {
      text: 'Open a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${setupGas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: 'Do one qualifying action each week, such as a deposit, a borrow, a swap or a vote.',
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
  return { steps, economics: { min_capital_usd: capital, total_gas_usd: totalGas, active_hours: activeHours, cost_per_hour_usd: costPerHour, hold_days: hold } };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

// ---------------------------------------------------------------- validation

/** Protocols whose token already trades and whose market cap is observed: the validation set. */
function validationSet(protocols: SnapshotProtocol[]): SnapshotProtocol[] {
  return protocols.filter(
    (p) => !isPreToken(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0 && p.listed_at !== null && /^\d{4}-\d{2}-\d{2}$/.test(p.listed_at as string),
  );
}

/** Predict a traded protocol's market cap from its TVL with the given terms. */
function predictMcap(
  p: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  peerMedianLog: (category: string | null, excludeSlug?: string) => number,
  terms: TermsUsed,
): number {
  const logMult = terms.peer ? peerMedianLog(p.category) : peerMedianLog(null);
  const mult = Math.exp(logMult);
  const sizeF = terms.size ? sizeFactor(p.tvl_usd, model) : 1;
  const { mult: growthMult } = growthMultiplier(p.change_7d, model);
  const gMult = terms.growth ? growthMult : 1;
  const age = ageDays(asOf, p.listed_at);
  const mMult = terms.maturity ? maturityMultiplier(age, model) : 1;
  return Math.max(1, p.tvl_usd * mult * sizeF * gMult * mMult);
}

/** Median absolute percentage error of predicted market caps against the
 * observed ones. The median, not the mean: a few protocols whose TVL dwarfs
 * their market cap (or the reverse) would otherwise decide the whole score. */
function mdape(items: { p: SnapshotProtocol; pred: number }[]): number {
  if (items.length === 0) return 0;
  const errs = items.map(({ p, pred }) => Math.abs(pred - (p.mcap_usd as number)) / (p.mcap_usd as number)).sort((a, b) => a - b);
  const mid = Math.floor(errs.length / 2);
  return errs.length % 2 === 1 ? errs[mid]! : (errs[mid - 1]! + errs[mid]!) / 2;
}

/** Run both held-out tests and decide which value terms survive. */
export function validateTerms(snapshot: Snapshot, model: ModelConstants = MODEL): ValidationResult {
  const set = validationSet(snapshot.protocols);
  const terms: (keyof TermsUsed)[] = ['peer', 'size', 'growth', 'maturity'];
  const all: TermsUsed = { peer: true, size: true, growth: true, maturity: true };
  const without = (term: keyof TermsUsed): TermsUsed => ({ ...all, [term]: false });

  // Walk-forward: train peer medians on the older 70% by listing date, test on the newer 30%.
  // The medians are the scoring model's own shrunk medians (category logs shrunk
  // toward the global median with a prior of 5), so the test judges the model as scored.
  const byDate = [...set].sort((a, b) => (a.listed_at as string) < (b.listed_at as string) ? -1 : 1);
  const cut = Math.floor(byDate.length * 0.7);
  const train = byDate.slice(0, cut);
  const test = byDate.slice(cut);
  const trainGlobalLog = median(train.map((p) => Math.log((p.mcap_usd as number) / p.tvl_usd)));
  const trainMedianLog = (category: string | null): number => {
    if (category === null) return trainGlobalLog;
    const logs = train
      .filter((p) => (p.category ?? 'Uncategorised') === (category ?? 'Uncategorised'))
      .map((p) => Math.log((p.mcap_usd as number) / p.tvl_usd));
    if (logs.length === 0) return trainGlobalLog;
    return (logs.reduce((a, b) => a + b, 0) + 5 * trainGlobalLog) / (logs.length + 5);
  };
  const wfFull = mdape(test.map((p) => ({ p, pred: predictMcap(p, snapshot.as_of, model, trainMedianLog, all) })));
  const wfWithout: Record<string, number> = {};
  for (const t of terms) wfWithout[t] = mdape(test.map((p) => ({ p, pred: predictMcap(p, snapshot.as_of, model, trainMedianLog, without(t)) })));

  // Leave-one-out: each protocol's peers exclude itself, with the same shrinkage.
  const looMedianLog = (category: string | null, excludeSlug?: string): number => {
    const rest = set.filter((p) => p.slug !== excludeSlug);
    const globalLog = median(rest.map((p) => Math.log((p.mcap_usd as number) / p.tvl_usd)));
    if (category === null) return globalLog;
    const logs = rest
      .filter((p) => (p.category ?? 'Uncategorised') === (category ?? 'Uncategorised'))
      .map((p) => Math.log((p.mcap_usd as number) / p.tvl_usd));
    if (logs.length === 0) return globalLog;
    return (logs.reduce((a, b) => a + b, 0) + 5 * globalLog) / (logs.length + 5);
  };
  const looFull = mdape(set.map((p) => ({ p, pred: predictMcap(p, snapshot.as_of, model, (c) => looMedianLog(c, p.slug), all) })));
  const looWithout: Record<string, number> = {};
  for (const t of terms) looWithout[t] = mdape(set.map((p) => ({ p, pred: predictMcap(p, snapshot.as_of, model, (c) => looMedianLog(c, p.slug), without(t)) })));

  // A term survives when the full model beats the model without it on BOTH
  // tests, or beats it on one by more than 0.5 points while staying within
  // 0.5 points on the other: a term that helps one split and is neutral on
  // the other is not a lucky term, and a term that clearly hurts either split
  // is dropped.
  const TOL = 0.005;
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const t of terms) {
    const wfGain = (wfWithout[t] as number) - wfFull;
    const looGain = (looWithout[t] as number) - looFull;
    if ((wfGain > 0 && looGain > 0) || (wfGain > TOL && looGain > -TOL) || (looGain > TOL && wfGain > -TOL)) kept.push(t);
    else dropped.push(t);
  }
  return {
    terms_tested: [...terms],
    terms_kept: kept,
    terms_dropped: dropped,
    walk_forward: { n_test: test.length, mdape_full: round4(wfFull), mdape_without: Object.fromEntries(Object.entries(wfWithout).map(([k, v]) => [k, round4(v)])) },
    leave_one_out: { n_test: set.length, mdape_full: round4(looFull), mdape_without: Object.fromEntries(Object.entries(looWithout).map(([k, v]) => [k, round4(v)])) },
  };
}

// ---------------------------------------------------------------- accounting & odds validation

/**
 * The whole snapshot, accounted once: every protocol is either ranked on the
 * board, already records a token, or is set aside for exactly one reason.
 * The reasons are the board's own filters, applied in isRankable's order
 * (category, then versioned name, then wrapped/staked name, then an
 * exchange's name); a protocol that passes every filter but is not on the
 * board is below the board's cut. Every count is computed from the snapshot;
 * ranked + has_token + set_aside.total always equals the universe total.
 */
export interface UniverseAccounting {
  total: number;
  ranked: number;
  has_token: number;
  /** Of the has-token protocols, those with a usable price pair (TVL and market cap both positive): the peer fitting set. */
  has_token_priced: number;
  /** Of the has-token protocols, those without a usable price pair: a token is recorded, but no cap the model can fit on. */
  has_token_unpriced: number;
  set_aside: {
    total: number;
    excluded_category: number;
    versioned_name: number;
    wrapped_staked_name: number;
    exchange_prefix: number;
    rankable_below_cut: number;
  };
}

/** Count every protocol in the snapshot exactly once, as the interface above states. */
export function universeAccounting(snapshot: Snapshot, board: BoardRow[]): UniverseAccounting {
  const onBoard = new Set(board.map((r) => r.slug));
  const setAside = { total: 0, excluded_category: 0, versioned_name: 0, wrapped_staked_name: 0, exchange_prefix: 0, rankable_below_cut: 0 };
  let hasToken = 0;
  let hasTokenPriced = 0;
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) {
      hasToken += 1;
      if (p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0) hasTokenPriced += 1;
      continue;
    }
    if (onBoard.has(p.slug)) continue;
    setAside.total += 1;
    if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) setAside.excluded_category += 1;
    else if (VERSIONED.test(p.name)) setAside.versioned_name += 1;
    else if (WRAPPED_WORD.test(p.name)) setAside.wrapped_staked_name += 1;
    else if (EXCHANGE_PREFIX.test(p.name)) setAside.exchange_prefix += 1;
    else setAside.rankable_below_cut += 1;
  }
  return {
    total: snapshot.protocols.length,
    ranked: board.length,
    has_token: hasToken,
    has_token_priced: hasTokenPriced,
    has_token_unpriced: hasToken - hasTokenPriced,
    set_aside: setAside,
  };
}

/**
 * A held-out check of the odds estimator itself, mirroring the value model's
 * walk-forward: the odds table is rebuilt from the older 70% of protocols by
 * listing date (the same shrinkage and the same [0.05, 0.95] clamp the board
 * applies) and scored against the token status the snapshot records for the
 * newer 30%. The baseline predicts the training split's global rate for every
 * test protocol. The outcome scored is the status at the snapshot date, not a
 * future launch; protocols with no listing date sit the test out and are
 * counted in n_undated. This validates the odds only: it changes no board
 * number, and odds stay out of the value terms (see the odds experiment in
 * TEST_LOG section 10, where odds as a value term degraded walk-forward MdAPE).
 */
export interface OddsValidation {
  n_train: number;
  n_test: number;
  n_undated: number;
  train_global_rate: number;
  test_global_rate: number;
  brier: number;
  log_loss: number;
  baseline_brier: number;
  baseline_log_loss: number;
}

/** Run the held-out odds check described above. */
export function validateOdds(snapshot: Snapshot, model: ModelConstants = MODEL): OddsValidation {
  const dated = snapshot.protocols.filter((p) => p.listed_at !== null && /^\d{4}-\d{2}-\d{2}$/.test(p.listed_at as string));
  const sorted = [...dated].sort((a, b) => {
    const da = a.listed_at as string;
    const db = b.listed_at as string;
    if (da !== db) return da < db ? -1 : 1;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
  const cut = Math.floor(sorted.length * 0.7);
  const train = sorted.slice(0, cut);
  const test = sorted.slice(cut);
  const fit = fitOdds(train, snapshot.as_of, ODDS_KEPT_FEATURES);
  const score = (predict: (p: SnapshotProtocol) => number): { brier: number; logLoss: number } => {
    let brier = 0;
    let logLoss = 0;
    for (const p of test) {
      const y = isPreToken(p) ? 0 : 1;
      const q = clampOdds(predict(p));
      brier += (q - y) * (q - y);
      logLoss -= y * Math.log(q) + (1 - y) * Math.log(1 - q);
    }
    return { brier: round4(brier / test.length), logLoss: round4(logLoss / test.length) };
  };
  const modelScore = score((p) => predictOdds(fit, ODDS_KEPT_FEATURES, p, snapshot.as_of));
  const baseScore = score(() => fit.global);
  return {
    n_train: train.length,
    n_test: test.length,
    n_undated: snapshot.protocols.length - dated.length,
    train_global_rate: round4(fit.global),
    test_global_rate: round4(test.filter((p) => !isPreToken(p)).length / test.length),
    brier: modelScore.brier,
    log_loss: modelScore.logLoss,
    baseline_brier: baseScore.brier,
    baseline_log_loss: baseScore.logLoss,
  };
}

// ---------------------------------------------------------------- evidence (R5)

/** One step of the value model's build-up ablation: the held-out errors after adding this term. */
export interface ValueAblationStep {
  step: string;
  loo_mdape: number;
  wf_mdape: number;
  verdict: string;
}

/** One step of the odds model's build-up ablation: held-out Brier score and share called right after adding this feature. */
export interface OddsAblationStep {
  step: string;
  tf_brier: number;
  tf_right: number;
  wf_brier: number;
  wf_right: number;
  verdict: string;
}

/** Range calibration on one held-out split: shares of real market caps inside the calibrated bands. */
export interface HonestySplit {
  n: number;
  within3: number;
  in2575: number;
  in1090: number;
}

/** Range honesty on both held-out splits. The stated levels are 50% for P25–P75 and 80% for P10–P90. */
export interface RangeHonesty {
  loo: HonestySplit;
  wf: HonestySplit;
}

/**
 * The interval calibration: empirical quantiles of the value model's
 * leave-one-out log-residuals on the traded validation set, at the
 * precision data.js ships, so the page and the checker apply exactly the
 * factors the program applied. A row's P25–P75 band is its point value
 * times exp(q25)..exp(q75); its P10–P90 band times exp(q10)..exp(q90).
 */
export interface IntervalCalibration {
  n: number;
  q10: number;
  q25: number;
  q75: number;
  q90: number;
}

/** One fitted coefficient with its bootstrap standard error. */
export interface CoefRow {
  name: string;
  est: number;
  se: number;
}

/** The R5 evidence bundle the dashboard renders: ablations, range honesty, coefficients. */
export interface Evidence {
  value_ablation: ValueAblationStep[];
  odds_ablation: OddsAblationStep[];
  range_honesty: RangeHonesty;
  coefficients_value: CoefRow[];
  coefficients_odds: CoefRow[];
}

/** A category's log-ratios shrunk toward the global log-median with a prior of 5: the peer fit's own shrinkage. */
function shrunkLogMedian(logs: number[], globalLog: number): number {
  if (logs.length === 0) return globalLog;
  return (logs.reduce((a, b) => a + b, 0) + 5 * globalLog) / (logs.length + 5);
}

/**
 * The value model built up term by term, in formula order, scored on the
 * same two held-out tests validateTerms uses (leave-one-out over the
 * validation set, walk-forward by listing date). The verdicts are
 * validateTerms' own kept/dropped decisions — the leave-one-out test,
 * which removes one term from the full model — printed beside the
 * build-up errors, which answer the different question of what each term
 * adds on the way up. The two views need not agree step by step; the
 * model follows the leave-one-out decisions, and no term changes hands
 * on this table's evidence alone.
 */
export function ablateValue(snapshot: Snapshot, validation: ValidationResult, model: ModelConstants = MODEL): ValueAblationStep[] {
  const set = validationSet(snapshot.protocols);
  const asOf = snapshot.as_of;
  type Mode = 'flat' | 'global' | 'peer';
  const kept = (t: string): string => (validation.terms_kept.includes(t) ? 'kept' : 'not kept');
  const defs: { step: string; mode: Mode; extra: (keyof TermsUsed)[]; verdict: string }[] = [
    { step: 'TVL alone (flat)', mode: 'flat', extra: [], verdict: 'baseline' },
    { step: '+ global median', mode: 'global', extra: [], verdict: 'baseline' },
    { step: '+ peer (category median)', mode: 'peer', extra: [], verdict: kept('peer') },
    { step: '+ size', mode: 'peer', extra: ['size'], verdict: kept('size') },
    { step: '+ growth', mode: 'peer', extra: ['size', 'growth'], verdict: kept('growth') },
    { step: '+ maturity (full model)', mode: 'peer', extra: ['size', 'growth', 'maturity'], verdict: kept('maturity') },
  ];
  const predict = (p: SnapshotProtocol, medianLog: (category: string | null) => number, d: (typeof defs)[number]): number => {
    let v = p.tvl_usd;
    if (d.mode === 'global') v *= Math.exp(medianLog(null));
    if (d.mode === 'peer') v *= Math.exp(medianLog(p.category));
    if (d.extra.includes('size')) v *= sizeFactor(p.tvl_usd, model);
    if (d.extra.includes('growth')) v *= growthMultiplier(p.change_7d, model).mult;
    if (d.extra.includes('maturity')) v *= maturityMultiplier(ageDays(asOf, p.listed_at), model);
    return Math.max(1, v);
  };
  const looMedian = (excludeSlug: string): ((category: string | null) => number) => {
    const rest = set.filter((p) => p.slug !== excludeSlug);
    const g = median(rest.map((p) => Math.log((p.mcap_usd as number) / p.tvl_usd)));
    return (category: string | null): number =>
      category === null
        ? g
        : shrunkLogMedian(
            rest.filter((p) => (p.category ?? 'Uncategorised') === (category ?? 'Uncategorised')).map((p) => Math.log((p.mcap_usd as number) / p.tvl_usd)),
            g,
          );
  };
  const byDate = [...set].sort((a, b) => ((a.listed_at as string) < (b.listed_at as string) ? -1 : 1));
  const cut = Math.floor(byDate.length * 0.7);
  const train = byDate.slice(0, cut);
  const test = byDate.slice(cut);
  const trainG = median(train.map((p) => Math.log((p.mcap_usd as number) / p.tvl_usd)));
  const wfMedian = (category: string | null): number =>
    category === null
      ? trainG
      : shrunkLogMedian(
          train.filter((p) => (p.category ?? 'Uncategorised') === (category ?? 'Uncategorised')).map((p) => Math.log((p.mcap_usd as number) / p.tvl_usd)),
          trainG,
        );
  return defs.map((d) => ({
    step: d.step,
    loo_mdape: round4(mdape(set.map((p) => ({ p, pred: predict(p, looMedian(p.slug), d) })))),
    wf_mdape: round4(mdape(test.map((p) => ({ p, pred: predict(p, wfMedian, d) })))),
    verdict: d.verdict,
  }));
}

/**
 * The odds model built up feature by feature, in the order age, size,
 * growth, chain count, category, scored two ways: ten-fold
 * cross-validation over all 758 protocols (folds by slug order, refit per
 * fold) and the time-split walk-forward validateOdds uses. A feature is
 * kept only when its step lowers the Brier score on BOTH tests. The
 * adopted row scores the kept subset (base + age + category); the last
 * row scores the previous production model — the category prevalence
 * table — held out the same way, so the change of odds model is itself
 * an evidenced claim, not a preference.
 */
export function ablateOdds(snapshot: Snapshot, model: ModelConstants = MODEL): OddsAblationStep[] {
  const asOf = snapshot.as_of;
  const outcome = (p: SnapshotProtocol): number => (isPreToken(p) ? 0 : 1);
  const bySlugOrder = [...snapshot.protocols].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const dated = snapshot.protocols.filter((p) => p.listed_at !== null && /^\d{4}-\d{2}-\d{2}$/.test(p.listed_at as string));
  const dSorted = [...dated].sort((a, b) => {
    const da = a.listed_at as string;
    const db = b.listed_at as string;
    if (da !== db) return da < db ? -1 : 1;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
  const dCut = Math.floor(dSorted.length * 0.7);
  const oTrain = dSorted.slice(0, dCut);
  const oTest = dSorted.slice(dCut);
  const tally = (scores: { q: number; y: number }[]): { brier: number; right: number } => {
    let brier = 0;
    let right = 0;
    for (const { q, y } of scores) {
      brier += (q - y) * (q - y);
      if ((q >= 0.5) === (y === 1)) right += 1;
    }
    return { brier: brier / scores.length, right: right / scores.length };
  };
  const evalFeatures = (features: OddsFeature[]): { tf: { brier: number; right: number }; wf: { brier: number; right: number } } => {
    const tfScores: { q: number; y: number }[] = [];
    for (let f = 0; f < 10; f++) {
      const fit = fitOdds(
        bySlugOrder.filter((_, i) => i % 10 !== f),
        asOf,
        features,
      );
      bySlugOrder.forEach((p, i) => {
        if (i % 10 === f) tfScores.push({ q: predictOdds(fit, features, p, asOf), y: outcome(p) });
      });
    }
    const wfFit = fitOdds(oTrain, asOf, features);
    return {
      tf: tally(tfScores),
      wf: tally(oTest.map((p) => ({ q: predictOdds(wfFit, features, p, asOf), y: outcome(p) }))),
    };
  };
  const prefixes: { step: string; features: OddsFeature[] }[] = [
    { step: 'Base rate', features: [] },
    { step: '+ age', features: ['age'] },
    { step: '+ size', features: ['age', 'size'] },
    { step: '+ growth', features: ['age', 'size', 'growth'] },
    { step: '+ chain count', features: ['age', 'size', 'growth', 'chains'] },
    { step: '+ category (full)', features: [...ODDS_FEATURES] },
  ];
  const rows: OddsAblationStep[] = [];
  let prev: { tf: number; wf: number } | null = null;
  for (const { step, features } of prefixes) {
    const e = evalFeatures(features);
    const verdict = prev === null ? 'baseline' : e.tf.brier < prev.tf && e.wf.brier < prev.wf ? 'kept' : 'not kept';
    rows.push({ step, tf_brier: round4(e.tf.brier), tf_right: round4(e.tf.right), wf_brier: round4(e.wf.brier), wf_right: round4(e.wf.right), verdict });
    prev = { tf: e.tf.brier, wf: e.wf.brier };
  }
  const adopted = evalFeatures(ODDS_KEPT_FEATURES);
  rows.push({
    step: 'Adopted: base + age + category',
    tf_brier: round4(adopted.tf.brier),
    tf_right: round4(adopted.tf.right),
    wf_brier: round4(adopted.wf.brier),
    wf_right: round4(adopted.wf.right),
    verdict: 'adopted',
  });
  const prevScores: { q: number; y: number }[] = [];
  for (let f = 0; f < 10; f++) {
    const table = tokenOddsTable(
      bySlugOrder.filter((_, i) => i % 10 !== f),
      model,
    );
    bySlugOrder.forEach((p, i) => {
      if (i % 10 === f) prevScores.push({ q: clampOdds(table.byCategory.get(p.category ?? 'Uncategorised') ?? table.global), y: outcome(p) });
    });
  }
  const prevTable = tokenOddsTable(oTrain, model);
  const prevTf = tally(prevScores);
  const prevWf = tally(oTest.map((p) => ({ q: clampOdds(prevTable.byCategory.get(p.category ?? 'Uncategorised') ?? prevTable.global), y: outcome(p) })));
  rows.push({
    step: 'Previous: category prevalence alone',
    tf_brier: round4(prevTf.brier),
    tf_right: round4(prevTf.right),
    wf_brier: round4(prevWf.brier),
    wf_right: round4(prevWf.right),
    verdict: 'superseded',
  });
  return rows;
}

/** Nearest-rank quantile of an ascending array: the convention every interval in this program uses. */
const nearestRank = (sorted: number[], q: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))]!;

/** The non-peer factors of a held-out prediction, under the kept terms. */
function heldOutFactors(p: SnapshotProtocol, terms: TermsUsed, model: ModelConstants, asOf: string): number {
  let v = 1;
  if (terms.size) v *= sizeFactor(p.tvl_usd, model);
  if (terms.growth) v *= growthMultiplier(p.change_7d, model).mult;
  if (terms.maturity) v *= maturityMultiplier(ageDays(asOf, p.listed_at), model);
  return v;
}

type LogRow = { slug: string; cat: string; log: number };
const toLogRows = (ps: SnapshotProtocol[]): LogRow[] =>
  ps.map((q) => ({ slug: q.slug, cat: q.category ?? 'Uncategorised', log: Math.log((q.mcap_usd as number) / q.tvl_usd) }));

/** The shrunk category log-median of a pool of traded comps, or the pool's global log-median when the peer term is off. */
function catLogMedian(pool: LogRow[], p: SnapshotProtocol, terms: TermsUsed): number {
  const g = median(pool.map((e) => e.log));
  if (!terms.peer) return g;
  return shrunkLogMedian(
    pool.filter((e) => e.cat === (p.category ?? 'Uncategorised')).map((e) => e.log),
    g,
  );
}

/** Leave-one-out predictions over a set of traded comps: each protocol's peers exclude itself. */
function looPredictions(set: SnapshotProtocol[], terms: TermsUsed, model: ModelConstants, asOf: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of set) {
    const pool = toLogRows(set.filter((q) => q.slug !== p.slug));
    out.set(p.slug, Math.max(1, p.tvl_usd * Math.exp(catLogMedian(pool, p, terms)) * heldOutFactors(p, terms, model, asOf)));
  }
  return out;
}

/** Empirical residual quantiles -> a calibration (log quantiles, rounded to the 4 decimals data.js ships). */
function calibrationFromResiduals(residuals: number[]): IntervalCalibration {
  const s = [...residuals].sort((a, b) => a - b);
  return {
    n: s.length,
    q10: round4(nearestRank(s, 0.1)),
    q25: round4(nearestRank(s, 0.25)),
    q75: round4(nearestRank(s, 0.75)),
    q90: round4(nearestRank(s, 0.9)),
  };
}

/**
 * The production calibration: leave-one-out residuals of the frozen value
 * model over the whole traded validation set (each protocol predicted by
 * peers that exclude itself), turned into band factors. Conformal-style:
 * the bands are the model's own held-out error distribution, applied
 * uniformly to every row — no per-row width is chosen by hand. The
 * residuals are of the value model before the odds factor (the validation
 * target is the traded cap itself); the odds stay a point factor, so the
 * bands calibrate the value model's spread, not the launch outcome.
 */
export function intervalCalibration(snapshot: Snapshot, terms: TermsUsed, model: ModelConstants = MODEL): IntervalCalibration {
  const set = validationSet(snapshot.protocols);
  const loo = looPredictions(set, terms, model, snapshot.as_of);
  return calibrationFromResiduals(set.map((p) => Math.log((p.mcap_usd as number) / loo.get(p.slug)!)));
}

/**
 * Range honesty, re-measured against the calibrated bands: on each split,
 * the share of real caps inside the P25–P75 band (stated 50%) and the
 * P10–P90 band (stated 80%) the calibration assigns, and the share of
 * point predictions within ×3 of the real cap. The leave-one-out row
 * calibrates and measures on the same residuals, so it lands near the
 * stated levels by construction; the walk-forward row is the honest
 * out-of-sample read — its factors are calibrated on leave-one-out
 * residuals inside the older 70% only, then applied to predictions for
 * the newer 30% fitted on that same training window.
 */
export function rangeHonesty(snapshot: Snapshot, terms: TermsUsed, model: ModelConstants = MODEL): RangeHonesty {
  const set = validationSet(snapshot.protocols);
  const asOf = snapshot.as_of;
  const summarize = (targets: SnapshotProtocol[], point: Map<string, number>, cal: IntervalCalibration): HonestySplit => {
    let within3 = 0;
    let in2575 = 0;
    let in1090 = 0;
    for (const p of targets) {
      const actual = p.mcap_usd as number;
      const pred = point.get(p.slug)!;
      if (Math.abs(Math.log(pred / actual)) <= Math.log(3)) within3 += 1;
      if (actual >= pred * Math.exp(cal.q25) && actual <= pred * Math.exp(cal.q75)) in2575 += 1;
      if (actual >= pred * Math.exp(cal.q10) && actual <= pred * Math.exp(cal.q90)) in1090 += 1;
    }
    const n = targets.length;
    return { n, within3: round4(within3 / n), in2575: round4(in2575 / n), in1090: round4(in1090 / n) };
  };
  const looPoint = looPredictions(set, terms, model, asOf);
  const loo = summarize(set, looPoint, calibrationFromResiduals(set.map((p) => Math.log((p.mcap_usd as number) / looPoint.get(p.slug)!))));
  const byDate = [...set].sort((a, b) => ((a.listed_at as string) < (b.listed_at as string) ? -1 : 1));
  const cut = Math.floor(byDate.length * 0.7);
  const train = byDate.slice(0, cut);
  const test = byDate.slice(cut);
  const trainLoo = looPredictions(train, terms, model, asOf);
  const wfCal = calibrationFromResiduals(train.map((p) => Math.log((p.mcap_usd as number) / trainLoo.get(p.slug)!)));
  const trainLogs = toLogRows(train);
  const wfPoint = new Map<string, number>();
  for (const p of test) wfPoint.set(p.slug, Math.max(1, p.tvl_usd * Math.exp(catLogMedian(trainLogs, p, terms)) * heldOutFactors(p, terms, model, asOf)));
  const wf = summarize(test, wfPoint, wfCal);
  return { loo, wf };
}

/**
 * The fitted coefficients a reader most needs, with bootstrap standard
 * errors: the peer multiples of the eight categories the board ranks
 * most (plus the global median) and the odds model's contributions (the
 * five age bands, then the same eight categories). B resamples under the
 * program's seed — of the traded fit set for the multiples, of the whole
 * snapshot for the odds — refit each time; the standard error is the
 * standard deviation across replicates. Estimates are the production
 * fits themselves.
 */
export function coefficients(snapshot: Snapshot, board: BoardRow[], model: ModelConstants = MODEL): { value: CoefRow[]; odds: CoefRow[] } {
  const counts = new Map<string, number>();
  for (const r of board) {
    const c = r.category ?? 'Uncategorised';
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const topCats = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 8)
    .map(([c]) => c);
  const std = (xs: number[]): number => {
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    return Math.sqrt(xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / xs.length);
  };
  const peers = peerMultiples(snapshot.protocols);
  const prod = fitOddsModel(snapshot.protocols, snapshot.as_of);
  const fitSet = snapshot.protocols.filter((p) => !isPreToken(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0);
  const ageLabels: [string, string][] = [
    ['0', 'age <180d'],
    ['1', 'age 180–545d'],
    ['2', 'age 545–1095d'],
    ['3', 'age >1095d'],
    ['u', 'age unknown'],
  ];
  const vSamples = new Map<string, number[]>([...topCats, '__global'].map((c) => [c, []]));
  const oSamples = new Map<string, number[]>();
  for (const [k] of ageLabels) oSamples.set(`age:${k}`, []);
  for (const c of topCats) oSamples.set(`cat:${c}`, []);
  const rand = mulberry32(BOOTSTRAP_SEED);
  for (let b = 0; b < BOOTSTRAP_B; b++) {
    const sample: SnapshotProtocol[] = new Array(fitSet.length);
    for (let i = 0; i < fitSet.length; i++) sample[i] = fitSet[Math.floor(rand() * fitSet.length)]!;
    const pm = peerMultiples(sample);
    for (const c of topCats) vSamples.get(c)!.push(pm.byCategory.get(c) ?? pm.global);
    vSamples.get('__global')!.push(pm.global);
    const all: SnapshotProtocol[] = new Array(snapshot.protocols.length);
    for (let i = 0; i < snapshot.protocols.length; i++) all[i] = snapshot.protocols[Math.floor(rand() * snapshot.protocols.length)]!;
    const fit = fitOdds(all, snapshot.as_of, ODDS_KEPT_FEATURES);
    for (const [k] of ageLabels) oSamples.get(`age:${k}`)!.push(fit.tables['age']?.[k] ?? 0);
    for (const c of topCats) oSamples.get(`cat:${c}`)!.push(fit.tables['category']?.[c] ?? 0);
  }
  const value: CoefRow[] = topCats.map((c) => ({ name: c, est: round4(peers.byCategory.get(c) ?? peers.global), se: round4(std(vSamples.get(c)!)) }));
  value.push({ name: 'global median', est: round4(peers.global), se: round4(std(vSamples.get('__global')!)) });
  const odds: CoefRow[] = ageLabels.map(([k, label]) => ({ name: label, est: prod.age[k] ?? 0, se: round4(std(oSamples.get(`age:${k}`)!)) }));
  for (const c of topCats) odds.push({ name: c, est: prod.category[c] ?? 0, se: round4(std(oSamples.get(`cat:${c}`)!)) });
  return { value, odds };
}

// ---------------------------------------------------------------- hurdle, break-even, intervals, proofs

/**
 * The hurdle assumption: what a farm plan's deposit could earn risk-free
 * over its hold instead. This is a labelled assumption constant of this
 * program (4.0% per year), NOT a fetched rate: it is never read from the
 * snapshot or the network, and the dashboard names it as an assumption
 * wherever it is used.
 */
export const TBILL_ASSUMPTION = 0.04;

/**
 * The verdict bands, as shares of a row's implied value: a plan whose
 * break-even airdrop share is at most 0.001% of the implied value is a
 * FARM, at most 0.005% a THIN, above that a SKIP. The bands are this
 * program's own editorial rule, stated here and on the method page; they
 * grade the break-even, never the protocol.
 */
export const VERDICT_FARM_SHARE = 0.00001;
export const VERDICT_THIN_SHARE = 0.00005;

/** Bootstrap replicates and the fixed seed of its deterministic PRNG. */
export const BOOTSTRAP_B = 200;
export const BOOTSTRAP_SEED = 20261129;

const round2 = (n: number): number => Math.round(n * 100) / 100;
/** Round to 3 significant figures: break-even shares run from 1e-7 to 1e-4, where fixed decimals would erase them. */
const roundSig = (n: number): number => {
  if (n === 0) return 0;
  const p = Math.pow(10, 3 - Math.ceil(Math.log10(Math.abs(n))));
  return Math.round(n * p) / p;
};

/** A break-even share as a percent with up to six decimals: 0.000013%, 0.007448%. */
export function sharePct(share: number): string {
  const s = (share * 100).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return `${s}%`;
}

/**
 * One row's farm plan, solved against the hurdle. The plan's out-of-pocket
 * cost is its total gas; its deposit is not spent but parked, so the hurdle
 * charges it the yield it gives up at TBILL_ASSUMPTION over the hold. The
 * all-in cost is the airdrop value at which the plan's net is exactly zero,
 * and the break-even share is that cost as a share of the row's implied
 * value (which already carries the token odds as a factor). Every input is
 * a number the program already computed for the row; nothing is fetched
 * and no protocol fact is invented.
 */
export interface FarmPlan {
  tbill_opportunity_usd: number;
  all_in_cost_usd: number;
  breakeven_share: number;
  verdict: 'farm' | 'thin' | 'skip';
}

/** Solve one board row's break-even against the hurdle, as described above. */
export function farmPlan(row: BoardRow): FarmPlan {
  const f = row.farm;
  const opportunity = round2((f.min_capital_usd * TBILL_ASSUMPTION * f.hold_days) / 365);
  const allIn = round2(f.total_gas_usd + opportunity);
  const share = roundSig(allIn / row.implied_value_usd);
  const verdict = share <= VERDICT_FARM_SHARE ? 'farm' : share <= VERDICT_THIN_SHARE ? 'thin' : 'skip';
  return { tbill_opportunity_usd: opportunity, all_in_cost_usd: allIn, breakeven_share: share, verdict };
}

/**
 * Re-derive one implied value from the row's own inputs and the published
 * tables and constants. This is a second, separate writing of scoreOne's
 * arithmetic — same clamps, same factor order, same final rounding — so
 * the cover proof and the dashboard's own recompute (a third writing, in
 * the page) check the board instead of restating it.
 */
export function rederiveImplied(
  p: { tvl_usd: number; category: string | null; change_7d: number | null },
  age: number | null,
  model: ModelConstants,
  peers: { byCategory: Map<string, number>; global: number },
  odds: OddsModel,
  terms: TermsUsed,
): number {
  const peerMultiple = terms.peer ? (peers.byCategory.get(p.category ?? 'Uncategorised') ?? peers.global) : peers.global;
  const sizeF = terms.size ? sizeFactor(p.tvl_usd, model) : 1;
  const { mult: growthMult } = growthMultiplier(p.change_7d, model);
  const gMult = terms.growth ? growthMult : 1;
  const mMult = terms.maturity ? maturityMultiplier(age, model) : 1;
  const od = oddsFromModel(odds, p.category, age);
  return Math.max(1, Math.round(p.tvl_usd * peerMultiple * sizeF * gMult * mMult * od));
}

/**
 * The same re-derivation as rederiveImplied, but returning the product
 * before its final rounding, so the cover proof can state the largest
 * drift the rounding absorbs instead of only the match count.
 */
export function rederiveImpliedRaw(
  p: { tvl_usd: number; category: string | null; change_7d: number | null },
  age: number | null,
  model: ModelConstants,
  peers: { byCategory: Map<string, number>; global: number },
  odds: OddsModel,
  terms: TermsUsed,
): number {
  const peerMultiple = terms.peer ? (peers.byCategory.get(p.category ?? 'Uncategorised') ?? peers.global) : peers.global;
  const sizeF = terms.size ? sizeFactor(p.tvl_usd, model) : 1;
  const { mult: growthMult } = growthMultiplier(p.change_7d, model);
  const gMult = terms.growth ? growthMult : 1;
  const mMult = terms.maturity ? maturityMultiplier(age, model) : 1;
  const od = oddsFromModel(odds, p.category, age);
  return p.tvl_usd * peerMultiple * sizeF * gMult * mMult * od;
}

/** The coefficients bootstrap's record: how many replicates, which seed, how large the fitting set was. */
export interface BootstrapMeta {
  b: number;
  seed: number;
  n_fit: number;
}

/** One row's calibrated interval: the P10–P90 and P25–P75 bands of its implied value, and the rank range derived from them. */
export interface RowInterval {
  value_p10_usd: number;
  value_p90_usd: number;
  value_p25_usd: number;
  value_p75_usd: number;
  rank_p10: number;
  rank_p90: number;
}

/** mulberry32: a small deterministic PRNG. Same seed, same stream, on every run and every machine. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Calibrated intervals around the frozen fit. Every row's bands are its
 * point value times the calibration's factors — the same factors for
 * every row, from the value model's held-out residual distribution. The
 * rank range is derived from the bands alone: rank_p10 is the rank the
 * row would take if its own value landed at its P90 while every other
 * row stayed at its point value; rank_p90 the rank if it landed at its
 * P10. Point values and the ranking do not move.
 */
export function calibratedIntervals(board: BoardRow[], cal: IntervalCalibration): Map<string, RowInterval> {
  const f10 = Math.exp(cal.q10);
  const f25 = Math.exp(cal.q25);
  const f75 = Math.exp(cal.q75);
  const f90 = Math.exp(cal.q90);
  const points = board.map((r) => r.implied_value_usd);
  const intervals = new Map<string, RowInterval>();
  board.forEach((row, i) => {
    const point = row.implied_value_usd;
    const p10 = Math.max(1, Math.round(point * f10));
    const p90 = Math.round(point * f90);
    let best = 1;
    let worst = 1;
    points.forEach((v, k) => {
      if (k === i) return;
      if (v > p90) best += 1;
      if (v > p10) worst += 1;
    });
    intervals.set(row.slug, {
      value_p10_usd: p10,
      value_p90_usd: p90,
      value_p25_usd: Math.max(1, Math.round(point * f25)),
      value_p75_usd: Math.round(point * f75),
      rank_p10: best,
      rank_p90: worst,
    });
  });
  return intervals;
}

/**
 * The cover proofs: six statements about the outputs, each computed here
 * from the board and the snapshot, each checkable from board.json and
 * data.js alone. A tools/verify-proofs.mjs script re-checks every one
 * against the written files without this code, and the dashboard checks
 * them again live in the page; the counts below are the program's own
 * count, and all three must agree.
 */
export function coverProofs(
  snapshot: Snapshot,
  board: BoardRow[],
  accounting: UniverseAccounting,
  terms: TermsUsed,
  model: ModelConstants = MODEL,
): string[] {
  const n = board.length;
  const peers = peerMultiples(snapshot.protocols);
  const odds = fitOddsModel(snapshot.protocols, snapshot.as_of);
  let matched = 0;
  let maxDrift = 0;
  let bracketed = 0;
  let oddsInBounds = 0;
  let sixSteps = 0;
  let costExact = 0;
  for (const row of board) {
    if (rederiveImplied(row, row.age_days, model, peers, odds, terms) === row.implied_value_usd) matched += 1;
    maxDrift = Math.max(maxDrift, Math.abs(rederiveImpliedRaw(row, row.age_days, model, peers, odds, terms) - row.implied_value_usd));
    if (row.implied_low_usd <= row.implied_value_usd && row.implied_value_usd <= row.implied_high_usd) bracketed += 1;
    if (row.token_odds >= 0.05 && row.token_odds <= 0.95) oddsInBounds += 1;
    if (row.farm_steps.length === 6) sixSteps += 1;
    if (Math.abs(row.farm.total_gas_usd / row.farm.active_hours - row.farm.cost_per_hour_usd) <= 0.05) costExact += 1;
  }
  return [
    `Board: ${n} rows, ranks 1–${n} each exactly once, ${new Set(board.map((r) => r.slug)).size} unique slugs.`,
    `Universe: ${accounting.ranked} ranked + ${accounting.has_token} with a token + ${accounting.set_aside.total} set aside = ${accounting.total} protocols, each counted exactly once.`,
    `Order: implied value never rises as rank ascends — ${fmtMoney(board[0]!.implied_value_usd)} at #1 down to ${fmtMoney(board[n - 1]!.implied_value_usd)} at #${n}.`,
    `Re-derivation: ${matched} of ${n} implied values recompute from row inputs and the published constants; the largest pre-rounding drift on any row is $${maxDrift.toFixed(2)}.`,
    `Ranges: ${bracketed} of ${n} rows bracket their value (low ≤ value ≤ high); token odds lie in [0.05, 0.95] on ${oddsInBounds} of ${n}.`,
    `Farm plans: ${sixSteps} of ${n} rows carry 6 steps; the $/hour equals total gas ÷ active hours at the printed precision on ${costExact} of ${n}.`,
  ];
}

// ---------------------------------------------------------------- board

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; validation: ValidationResult; terms: TermsUsed; calibration: IntervalCalibration } {
  const validation = validateTerms(snapshot, model);
  const terms: TermsUsed = {
    peer: validation.terms_kept.includes('peer'),
    size: validation.terms_kept.includes('size'),
    growth: validation.terms_kept.includes('growth'),
    maturity: validation.terms_kept.includes('maturity'),
  };
  const peers = peerMultiples(snapshot.protocols);
  const odds = fitOddsModel(snapshot.protocols, snapshot.as_of);
  const cal = intervalCalibration(snapshot, terms, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names, whatever the model thinks of it.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: rankable pre-token protocols below the watchlist floor, by TVL.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);
  // If the floor's early pool runs short, top up with rankable pre-token protocols at or above it.
  if (chosen.size < snapshot.watchlist.length + EARLY_ROWS) {
    const topUp = snapshot.protocols
      .filter((p) => !chosen.has(p.slug) && isRankable(p))
      .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
      .slice(0, snapshot.watchlist.length + EARLY_ROWS - chosen.size);
    for (const p of topUp) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const s = scoreOne(p, snapshot.as_of, model, peers, odds, terms, cal);
    return { p, s };
  });
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const board: BoardRow[] = scored.map((row, i) => {
    const { p, s } = row;
    const { steps, economics } = farmSteps(p, s.age);
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
      token_status: 'pre-token',
      age_days: s.age,
      implied_value_usd: s.implied,
      implied_low_usd: s.low,
      implied_high_usd: s.high,
      token_odds: round4(s.odds),
      why: whyLine(p, s, s.growthPct),
      model: {
        peer_multiple: round4(s.peerMultiple),
        size_factor: round4(s.sizeF),
        growth_pct: s.growthPct,
        growth_multiplier: round4(s.growthMult),
        maturity_multiplier: round4(s.maturityMult),
        age_days: s.age,
      },
      farm: economics,
      farm_steps: steps.map(stepText),
    };
  });
  return { board, validation, terms, calibration: cal };
}

/** The live-token protocols, by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with its break-even plan and calibrated interval. */
export function radarRow(row: BoardRow, plan: FarmPlan, interval: RowInterval): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    implied_low_usd: row.implied_low_usd,
    implied_high_usd: row.implied_high_usd,
    token_odds: row.token_odds,
    why: row.why,
    peer_multiple: row.model.peer_multiple,
    size_factor: row.model.size_factor,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    min_capital_usd: row.farm.min_capital_usd,
    cost_per_hour_usd: row.farm.cost_per_hour_usd,
    farm_steps: row.farm_steps,
    total_gas_usd: row.farm.total_gas_usd,
    active_hours: row.farm.active_hours,
    hold_days: row.farm.hold_days,
    tbill_opportunity_usd: plan.tbill_opportunity_usd,
    all_in_cost_usd: plan.all_in_cost_usd,
    breakeven_share: plan.breakeven_share,
    verdict: plan.verdict,
    value_p10_usd: interval.value_p10_usd,
    value_p90_usd: interval.value_p90_usd,
    value_p25_usd: interval.value_p25_usd,
    value_p75_usd: interval.value_p75_usd,
    rank_p10: interval.rank_p10,
    rank_p90: interval.rank_p90,
    watchlist: false,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const { board, validation, terms, calibration } = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const accounted = {
    ranked: board.length,
    live_shown: live.length,
    set_aside: snapshot.protocols.length - board.length - live.length,
    total: snapshot.protocols.length,
  };
  const accounting = universeAccounting(snapshot, board);
  const peers = peerMultiples(snapshot.protocols);
  const oddsModel = fitOddsModel(snapshot.protocols, snapshot.as_of);
  const intervals = calibratedIntervals(board, calibration);
  const fitCount = snapshot.protocols.filter((p) => !isPreToken(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0).length;
  const watch = new Set(snapshot.watchlist);
  const coefs = coefficients(snapshot, board, model);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    accounted,
    accounting,
    odds_validation: validateOdds(snapshot, model),
    validation,
    peer_by_category: Object.fromEntries(peers.byCategory),
    peer_global: peers.global,
    odds_model: oddsModel,
    evidence: {
      value_ablation: ablateValue(snapshot, validation, model),
      odds_ablation: ablateOdds(snapshot, model),
      range_honesty: rangeHonesty(snapshot, terms, model),
      coefficients_value: coefs.value,
      coefficients_odds: coefs.odds,
    },
    board_total_implied_usd: board.reduce((a, r) => a + r.implied_value_usd, 0),
    board_total_tvl_usd: board.reduce((a, r) => a + r.tvl_usd, 0),
    board_checksum: createHash('sha256').update(`${JSON.stringify({ rows: board })}\n`).digest('hex').slice(0, 12),
    tbill_assumption: TBILL_ASSUMPTION,
    bootstrap: { b: BOOTSTRAP_B, seed: BOOTSTRAP_SEED, n_fit: fitCount },
    calibration,
    proofs: coverProofs(snapshot, board, accounting, terms, model),
    rows: board.map((row) => {
      const rr = radarRow(row, farmPlan(row), intervals.get(row.slug)!);
      rr.watchlist = watch.has(row.slug);
      return rr;
    }),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
