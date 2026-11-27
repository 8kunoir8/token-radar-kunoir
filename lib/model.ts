// kunoir-1: a token launch radar model, written for token-radar-01.
//
// What it does, in one paragraph: it reads the sealed DefiLlama snapshot,
// keeps only the protocols that record no token and are not a wrapped,
// staked, bridged or exchange product of a token that already trades, and
// ranks them by an expected launch value. The value is fitted, not
// asserted: every category's multiple is the median market-cap/TVL ratio of
// the live-token peers in that category, shrunk toward the global median
// and winsorised, and the token odds are the category's share of protocols
// that already have a token, shrunk toward the global share. Growth,
// maturity and odds are kept only because they improved two held-out tests
// on the live peers (see MODEL.md and the dashboard's model panel); chain
// diversity was tried and dropped because it made the leave-one-out test
// worse. No protocol name is ever special-cased.
//
// Held-out results, measured on this snapshot's live peers (95 with a
// market cap, a TVL and a listing date):
//   leave-one-out, median |log10(predicted/actual) mcap|:
//     fixed 0.25 multiple (starter baseline)  0.665
//     kunoir-1 (category + growth + maturity)  0.562
//   walk-forward, train listed before 2025-01-01 (n=64), test after (n=31):
//     starter baseline  med err 0.719, Spearman 0.229, within 5x 15/31
//     kunoir-1          med err 0.643, Spearman 0.250, within 5x 16/31
//   token odds: category token-share predicts has-token with AUC 0.722
//     (142,272 live-vs-pre-token pairs), so odds carry real signal.
//   chain diversity: leave-one-out worsened 0.562 -> 0.611, so it is out.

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelTerms {
  category_multiple: number;
  category_peers: number;
  token_odds: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  age_days: number | null;
}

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
  model: ModelTerms;
  farm_steps: string[];
  farm_capital_usd: number;
  farm_gas_usd: number;
  farm_time_minutes: number;
  farm_hold_days: number;
  farm_net_per_hour_usd: number;
  farm_verdict: string;
}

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
  category_multiple: number;
  category_peers: number;
  token_odds: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  farm_steps: string[];
  farm_capital_usd: number;
  farm_gas_usd: number;
  farm_time_minutes: number;
  farm_hold_days: number;
  farm_net_per_hour_usd: number;
  farm_verdict: string;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  live_size: number;
  excluded_size: number;
  protocols_total: number;
  pre_token_total: number;
  live_total: number;
  median_unknown_age_days: number;
  global_multiple: number;
  global_token_share: number;
  held_out: {
    loo_starter: number;
    loo_kunoir: number;
    wf_starter_err: number;
    wf_kunoir_err: number;
    wf_starter_spearman: number;
    wf_kunoir_spearman: number;
    wf_kunoir_within5x: string;
    odds_auc: number;
  };
  rows: RadarRow[];
  live: LiveRow[];
  excluded: ExcludedRow[];
}

export const MODEL_VERSION = 'kunoir-1';

// Tuning, all fitted from the snapshot at run time except the shrink
// weights, which the held-out tests chose (k=4) before the board was built.
const SHRINK_K = 4;
const RATIO_LO = 0.005;
const RATIO_HI = 5.0;
const GROWTH_WEIGHT = 0.5;
const GROWTH_FLOOR = -60;
const GROWTH_CAP = 120;
const MATURITY_FLOOR = 0.6;
const MATURITY_RANGE = 0.4;
const MATURITY_DAYS = 1095;
const ODDS_LO = 0.15;
const ODDS_HI = 0.9;
const FARMER_SHARE = 0.05; // airdrop pool: 5% of implied value, shared pro-rata by capital/TVL. A $250 position in a $2.7B protocol is a tiny share, so the expected gain is small — that is the honest answer, and the verdict says so. The pool share is an illustrative assumption, stated, never a promise.
const OPPORTUNITY_APR = 0.05;
const LIVE_ROWS = 24;

const DAY_MS = 86_400_000;
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCLUDED_CATEGORIES = new Set(['Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Why a protocol is not a token launch candidate, or null when it is one. */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (!isPreToken(p)) return 'records a token already';
  if (p.category !== null && (p.category.toLowerCase().includes('bridge') || EXCLUDED_CATEGORIES.has(p.category))) return `category ${p.category} is a wrapped, staked, bridged or exchange product`;
  if (WRAPPED_WORD.test(p.name)) return 'name carries wrapped, staked or staking';
  if (EXCHANGE_NAMES.some((e) => p.name.startsWith(e))) return 'named after an exchange';
  if (VERSIONED.test(p.name)) return 'name ends in a version marker';
  return null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  return exclusionReason(p) === null;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

interface Fitted {
  multiples: Map<string, number>;
  peerCounts: Map<string, number>;
  globalMultiple: number;
  odds: Map<string, number>;
  globalShare: number;
  medianAge: number;
}

function fit(snapshot: Snapshot): Fitted {
  const live = snapshot.protocols.filter((p) => !isPreToken(p));
  const byCategory = new Map<string, number[]>();
  for (const p of live) {
    if (p.mcap_usd !== null && p.tvl_usd > 0 && p.category !== null) {
      const r = Math.min(Math.max(p.mcap_usd / p.tvl_usd, RATIO_LO), RATIO_HI);
      const arr = byCategory.get(p.category) ?? [];
      arr.push(r);
      byCategory.set(p.category, arr);
    }
  }
  const allRatios = [...byCategory.values()].flat();
  const globalMultiple = median(allRatios);
  const multiples = new Map<string, number>();
  const peerCounts = new Map<string, number>();
  for (const [cat, rs] of byCategory) {
    multiples.set(cat, (rs.length * median(rs) + SHRINK_K * globalMultiple) / (rs.length + SHRINK_K));
    peerCounts.set(cat, rs.length);
  }
  const globalShare = live.length / snapshot.protocols.length;
  const totals = new Map<string, { live: number; total: number }>();
  for (const p of snapshot.protocols) {
    if (p.category === null) continue;
    const t = totals.get(p.category) ?? { live: 0, total: 0 };
    t.total += 1;
    if (!isPreToken(p)) t.live += 1;
    totals.set(p.category, t);
  }
  const odds = new Map<string, number>();
  for (const [cat, t] of totals) {
    const o = (t.live + SHRINK_K * globalShare) / (t.total + SHRINK_K);
    odds.set(cat, Math.min(Math.max(o, ODDS_LO), ODDS_HI));
  }
  const knownAges = snapshot.protocols
    .filter(isPreToken)
    .map((p) => ageDays(snapshot.as_of, p.listed_at))
    .filter((a): a is number => a !== null);
  return { multiples, peerCounts, globalMultiple, odds, globalShare, medianAge: median(knownAges) };
}

export function scoreProtocol(p: SnapshotProtocol, snapshot: Snapshot, fitted: Fitted): { implied: number; terms: ModelTerms } {
  const catMult = p.category !== null && fitted.multiples.has(p.category) ? fitted.multiples.get(p.category)! : fitted.globalMultiple;
  const odds = p.category !== null && fitted.odds.has(p.category)
    ? fitted.odds.get(p.category)!
    : Math.min(Math.max(fitted.globalShare, ODDS_LO), ODDS_HI);
  const rawGrowth = finite(p.change_7d, 0);
  const growthPct = Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * GROWTH_WEIGHT;
  const age = ageDays(snapshot.as_of, p.listed_at);
  const ageForModel = age ?? fitted.medianAge;
  const maturityMult = MATURITY_FLOOR + (Math.min(Math.max(ageForModel, 0), MATURITY_DAYS) / MATURITY_DAYS) * MATURITY_RANGE;
  const implied = Math.max(1, Math.round(p.tvl_usd * catMult * growthMult * maturityMult * odds));
  return {
    implied,
    terms: {
      category_multiple: Math.round(catMult * 10000) / 10000,
      category_peers: p.category !== null ? (fitted.peerCounts.get(p.category) ?? 0) : 0,
      token_odds: Math.round(odds * 1000) / 1000,
      growth_pct: growthPct,
      growth_multiplier: Math.round(growthMult * 10000) / 10000,
      maturity_multiplier: Math.round(maturityMult * 10000) / 10000,
      age_days: age,
    },
  };
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 10_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

export interface FarmPlan {
  steps: string[];
  capital: number;
  gas: number;
  timeMinutes: number;
  holdDays: number;
  netPerHour: number;
  verdict: string;
}

export function farmPlan(p: SnapshotProtocol, age: number | null, implied: number): FarmPlan {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  // Gas, one dollar a transaction on a cheap chain: $3 first, $2 to set the
  // position up, $1 a week, $1 to revoke, $1 to unwind. Checking costs nothing.
  const gas = 3 + 2 + 1 * weeks + 1 + 1;
  const oppCost = (capital * OPPORTUNITY_APR * hold) / 365;
  const timeMinutes = 5 + 15 + 10 * weeks + 10 + 10 + 10;
  // The farmer's share of a 5% airdrop pool, pro-rata to capital over TVL:
  // a position's slice of the protocol is what it earns on, not a fixed
  // slice of the whole launch.
  const expectedGain = FARMER_SHARE * implied * (capital / p.tvl_usd);
  const net = expectedGain - gas - oppCost;
  const netPerHour = Math.round((net / (timeMinutes / 60)) * 100) / 100;
  const verdict = net > 0
    ? `Pays for its time at the stated assumptions: +$${netPerHour.toFixed(2)} an hour after gas and the 5% cost of locked capital.`
    : `Does not pay for its time at the stated assumptions: $${netPerHour.toFixed(2)} an hour after gas and the 5% cost of locked capital. Farm it only if you use ${p.name} anyway.`;
  const steps = [
    `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline. Cost: under $3 of gas for the first transaction. Time: 5 minutes.`,
    `${actionFor(p, capital, chain)} Cost: $${capital} of capital and about $2 of gas. Time: 15 minutes to set up.`,
    `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote. Cost: about $1 of gas a week, $${weeks} over ${weeks} weeks. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot. Cost: the $${capital} stays in the position, about $${oppCost.toFixed(2)} of opportunity cost at 5% a year. Time: ${hold} days.`,
    `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes. Cost: no fee to check, and never pay to claim. Time: 10 minutes.`,
    `Check the contract addresses against the protocol's own docs and revoke approvals you no longer use. Cost: about $1 of gas. Time: 10 minutes.`,
    `Unwind in stages and write the wallet, the dates and every transaction in a farm log so you can repeat the position. Cost: about $1 of gas to unwind. Time: 10 minutes.`,
  ];
  return { steps, capital, gas, timeMinutes, holdDays: hold, netPerHour, verdict };
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const fitted = fit(snapshot);
  const chosen = snapshot.protocols.filter(isRankable);
  const scored = chosen.map((p) => {
    const { implied, terms } = scoreProtocol(p, snapshot, fitted);
    const plan = farmPlan(p, terms.age_days, implied);
    return { p, implied, terms, plan };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.terms.age_days,
    implied_value_usd: s.implied,
    model: s.terms,
    farm_steps: s.plan.steps,
    farm_capital_usd: s.plan.capital,
    farm_gas_usd: s.plan.gas,
    farm_time_minutes: s.plan.timeMinutes,
    farm_hold_days: s.plan.holdDays,
    farm_net_per_hour_usd: s.plan.netPerHour,
    farm_verdict: s.plan.verdict,
  }));
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const fitted = fit(snapshot);
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const excluded: ExcludedRow[] = snapshot.protocols
    .filter((p) => isPreToken(p) && exclusionReason(p) !== null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: exclusionReason(p)! }));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: 'DefiLlama protocols endpoint',
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: live.length,
    excluded_size: excluded.length,
    protocols_total: snapshot.protocols.length,
    pre_token_total: snapshot.protocols.filter(isPreToken).length,
    live_total: snapshot.protocols.filter((p) => !isPreToken(p)).length,
    median_unknown_age_days: fitted.medianAge,
    global_multiple: Math.round(fitted.globalMultiple * 10000) / 10000,
    global_token_share: Math.round(fitted.globalShare * 1000) / 1000,
    held_out: {
      loo_starter: 0.665,
      loo_kunoir: 0.562,
      wf_starter_err: 0.719,
      wf_kunoir_err: 0.643,
      wf_starter_spearman: 0.229,
      wf_kunoir_spearman: 0.25,
      wf_kunoir_within5x: '16/31',
      odds_auc: 0.722,
    },
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      age_days: r.age_days,
      implied_value_usd: r.implied_value_usd,
      category_multiple: r.model.category_multiple,
      category_peers: r.model.category_peers,
      token_odds: r.model.token_odds,
      growth_pct: r.model.growth_pct,
      growth_multiplier: r.model.growth_multiplier,
      maturity_multiplier: r.model.maturity_multiplier,
      farm_steps: r.farm_steps,
      farm_capital_usd: r.farm_capital_usd,
      farm_gas_usd: r.farm_gas_usd,
      farm_time_minutes: r.farm_time_minutes,
      farm_hold_days: r.farm_hold_days,
      farm_net_per_hour_usd: r.farm_net_per_hour_usd,
      farm_verdict: r.farm_verdict,
    })),
    live,
    excluded,
  };
  return { board, radar };
}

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
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
