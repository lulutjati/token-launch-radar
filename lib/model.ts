// The radar's model: one sealed snapshot in, one ranked board out.
//
// The question the board answers: if this protocol issued a token today, on
// the record it has already built, what would that token be worth — and what
// should a farmer do about it? The answer is computed, never looked up: no
// protocol's name appears in this file's logic, and the same code scores
// every row from the snapshot's own figures.
//
//   implied = tvl x peerMultiple(category) x momentum x maturity x reach
//
// peerMultiple  The market's own yardstick. Protocols whose token already
//               trades give a multiple, mcap / tvl, winsorized so one wild
//               print cannot bend a category. A category is priced by the
//               median of its peers, shrunk toward the global median when
//               peers are few; a category with no peers takes the global
//               median outright.
// momentum      Seven-day TVL growth, clamped, at a little over half weight:
//               a protocol gathering deposits is worth more than the same
//               TVL standing still, and one bleeding deposits less.
// maturity      Time running with no token, read from listed_at to the
//               snapshot's as_of: a record that has survived four years
//               prices nearer its full multiple than one from last spring.
// reach         A small premium per extra chain served, capped: distribution
//               is part of what a token would price.
//
// The board ranks every rankable pre-token protocol — the watchlist (the
// floor) plus every early protocol below it — because a radar that only
// lists what the house already circled finds nothing. Protocols whose token
// already trades are never ranked: they are the comp set, carried apart.

/** One protocol exactly as the snapshot carries it: ten fields, no more. */
export interface Protocol {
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

/** The snapshot document the house sealed. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

/** The model's weights, stated in the dashboard and adjustable in its lab. */
export interface Weights {
  winsor_lo: number;
  winsor_hi: number;
  shrink_k: number;
  momentum_weight: number;
  momentum_floor: number;
  momentum_cap: number;
  maturity_base: number;
  maturity_span: number;
  maturity_days: number;
  unknown_age_days: number;
  reach_per_chain: number;
  reach_max_extra: number;
}

export const WEIGHTS: Weights = {
  winsor_lo: 0.02,
  winsor_hi: 8,
  shrink_k: 3,
  momentum_weight: 0.55,
  momentum_floor: -50,
  momentum_cap: 100,
  maturity_base: 0.7,
  maturity_span: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  reach_per_chain: 0.04,
  reach_max_extra: 4,
};

/** The model's version label, shown wherever its numbers are. */
export const MODEL_VERSION = 'peer-multiple-1';

/** The snapshot failed validation; the message says which part. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** Whole days from `listed_at` to `asOf`, never negative; null if either is unusable. */
export function ageInDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

/** Records no token: no market cap, no CoinGecko id, no symbol. */
export function recordsNoToken(p: Protocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version marker: a name ending in a release is another protocol's pool. */
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole word in the name that marks a wrapped or staked product. */
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

/** Exchange names a product may begin with: it is the exchange's own wrapper. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/**
 * Categories that are products of an asset that already trades, not
 * protocols waiting on a launch of their own — the watchlist rule, applied
 * to the whole board: WBTC is Bitcoin on Ethereum and prices as Bitcoin,
 * so a radar that ranked it as pre-token would be ranking a token that
 * already exists.
 */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** May the board rank it? It records no token and is no token's product. */
export function isRankable(p: Protocol): boolean {
  return (
    recordsNoToken(p) &&
    !VERSIONED_NAME.test(p.name) &&
    !PRODUCT_WORD.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name) &&
    !(p.category !== null && PRODUCT_CATEGORIES.has(p.category))
  );
}

/** A trading protocol usable as a comp: a token whose market cap and TVL are both on record. */
export function isComp(p: Protocol): boolean {
  return p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** The middle value of a non-empty list, averaged at the middle when even. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The comp set's multiples: the global median and every category's shrunk median. */
export interface CompTable {
  global_multiple: number;
  by_category: Map<string, { multiple: number; peers: number }>;
}

/** Build the comp table from the snapshot's trading protocols. */
export function compTable(snapshot: Snapshot, w: Weights = WEIGHTS): CompTable {
  const ratios: number[] = [];
  const perCategory = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (!isComp(p)) continue;
    const ratio = clamp(p.mcap_usd! / p.tvl_usd, w.winsor_lo, w.winsor_hi);
    ratios.push(ratio);
    if (p.category !== null) {
      const list = perCategory.get(p.category) ?? [];
      list.push(ratio);
      perCategory.set(p.category, list);
    }
  }
  const global = ratios.length > 0 ? median(ratios) : 0.25;
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [category, list] of perCategory) {
    const shrunk = (list.length * median(list) + w.shrink_k * global) / (list.length + w.shrink_k);
    byCategory.set(category, { multiple: shrunk, peers: list.length });
  }
  return { global_multiple: global, by_category: byCategory };
}

/** The multiple one protocol is priced at, and how many peers priced it. */
export function multipleFor(p: Protocol, comps: CompTable): { multiple: number; peers: number } {
  if (p.category !== null) {
    const entry = comps.by_category.get(p.category);
    if (entry !== undefined) return entry;
  }
  return { multiple: comps.global_multiple, peers: 0 };
}

/** The model's pieces for one protocol, before they are multiplied together. */
export interface Scoring {
  age_days: number | null;
  peer_multiple: number;
  peers: number;
  momentum: number;
  maturity: number;
  reach: number;
  implied_value_usd: number;
}

/** Score one pre-token protocol. Pure arithmetic on its own record. */
export function score(p: Protocol, asOf: string, comps: CompTable, w: Weights = WEIGHTS): Scoring {
  const age = ageInDays(asOf, p.listed_at);
  const { multiple, peers } = multipleFor(p, comps);
  const growth = p.change_7d === null ? 0 : clamp(p.change_7d, w.momentum_floor, w.momentum_cap);
  const momentum = 1 + (growth / 100) * w.momentum_weight;
  const ageForModel = age ?? w.unknown_age_days;
  const maturity = w.maturity_base + (Math.min(ageForModel, w.maturity_days) / w.maturity_days) * w.maturity_span;
  const reach = 1 + w.reach_per_chain * Math.min(Math.max(p.chains.length - 1, 0), w.reach_max_extra);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * momentum * maturity * reach));
  return { age_days: age, peer_multiple: round4(multiple), peers, momentum: round4(momentum), maturity: round4(maturity), reach: round4(reach), implied_value_usd: implied };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

// ---------------------------------------------------------------------------
// Farm plans. Generated per protocol from its category's playbook, its
// primary chain's gas, a capital tier from its TVL, and a hold window from
// its age. Every step carries its cost and its time inside the string, as
// the gate reads them.
// ---------------------------------------------------------------------------

/** Gas for one ordinary transaction on a chain, in dollars — a farmer's planning figure. */
const GAS_USD: Record<string, number> = {
  Ethereum: 7.5, Solana: 0.1, Base: 0.3, Arbitrum: 0.4, 'BNB Chain': 0.35,
  Polygon: 0.06, Avalanche: 0.7, Optimism: 0.35, Gnosis: 0.05, zkSync: 0.3,
  Linea: 0.35, Scroll: 0.4, Mantle: 0.1, Tron: 1.2, Sui: 0.05, Aptos: 0.05,
  Near: 0.05, Cosmos: 0.1, Bitcoin: 2.5, Fantom: 0.1, Cronos: 0.1,
};
const GAS_DEFAULT = 1;

/** Capital a farm position on this protocol reasonably needs, from its TVL tier. */
function capitalFor(tvl: number): number {
  if (tvl >= 5_000_000_000) return 500;
  if (tvl >= 1_000_000_000) return 300;
  if (tvl >= 250_000_000) return 200;
  if (tvl >= 50_000_000) return 120;
  if (tvl >= 10_000_000) return 75;
  return 40;
}

/** Days to hold so the position spans several weekly snapshots, from the protocol's age. */
function holdFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 75;
  if (age < 540) return 60;
  return 45;
}

const money = (n: number): string => (n >= 100 ? `$${Math.round(n)}` : `$${n.toFixed(2).replace(/\.?0+$/, '')}`);

/** The two core actions for a category: what a farmer actually does there. */
function coreActions(category: string | null, name: string, chain: string, capital: number): [string, string] {
  const c = (category ?? '').toLowerCase();
  const usd = `$${capital}`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return [
      `Supply ${usd} of USDC as collateral in ${name} on ${chain}, keeping the health factor above 2.0.`,
      `Borrow ${usd} worth at no more than 40% of the supply, then repay and re-borrow once to register borrowing activity.`,
    ];
  if (c.includes('dex') || c.includes('derivative') || c.includes('perpetual'))
    return [
      `Trade ${usd} of volume on ${name} on ${chain}, split across at least four swaps or one small hedged position.`,
      `Provide ${usd} to ${name}'s main liquidity pool or vault on ${chain} and leave the position untouched.`,
    ];
  if (c.includes('bridge') || c.includes('cross'))
    return [
      `Bridge ${usd} of USDC from Ethereum to ${chain} through ${name}, then bridge a smaller amount back a week later.`,
      `Use the bridged funds inside ${name}'s own app on ${chain} — a swap or a deposit — so both legs of the trip count.`,
    ];
  if (c.includes('staking') || c.includes('restak') || c.includes('collateral'))
    return [
      `Stake ${usd} of the native asset through ${name} on ${chain} and keep the staking receipt in the wallet.`,
      `Restake or delegate the receipt position once inside ${name}, or claim and restake the first reward payout.`,
    ];
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield') || c.includes('vault'))
    return [
      `Deposit ${usd} of USDC into a ${name} vault on ${chain} and hold the vault shares in the wallet.`,
      `Move a quarter of the position into a second ${name} vault or market so the wallet shows more than one allocation.`,
    ];
  if (c.includes('rwa') || c.includes('basis') || c.includes('stable'))
    return [
      `Mint or deposit ${usd} of the protocol's yield-bearing asset through ${name} on ${chain} and hold it.`,
      `Make one redemption-and-remint cycle of a quarter of the position after the first month, so both directions register.`,
    ];
  if (c.includes('chain') || c.includes('l2') || c.includes('rollup'))
    return [
      `Bridge ${usd} of ETH or USDC to ${chain} and make five ordinary transactions in ${name}'s ecosystem apps.`,
      `Deploy one throwaway contract or mint one free NFT on ${chain} to mark the wallet as a builder-grade user.`,
    ];
  return [
    `Deposit ${usd} of USDC into ${name} on ${chain} through its main app and keep the position open.`,
    `Make one second, different action in ${name} — a swap, a vote or a smaller top-up deposit — a week later.`,
  ];
}

/**
 * One protocol's farm plan: seven steps, each a single string carrying the
 * action, its cost and its time, inside the gate's 20..600 characters.
 */
export function farmPlan(p: Protocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'Ethereum';
  const gas = GAS_USD[chain] ?? GAS_DEFAULT;
  const capital = capitalFor(p.tvl_usd);
  const hold = holdFor(age);
  const [first, second] = coreActions(p.category, p.name, chain, capital);
  const weekly = Math.max(0.5, gas * 2);
  const steps = [
    `Open a fresh wallet for ${p.name} alone, back its seed phrase up offline, and fund it on ${chain}. Cost: about ${money(gas * 2)} of gas to fund and approve. Time: 10 minutes.`,
    `${first} Cost: $${capital} of capital plus about ${money(gas * 2)} of gas. Time: 20 minutes to set up.`,
    `${second} Cost: about ${money(gas * 2)} of gas on top of the position. Time: 15 minutes.`,
    `Repeat one small qualifying action in ${p.name} every week — a top-up, a swap or a claim — so no week in the window is idle. Cost: about ${money(weekly)} of gas a week. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days so it appears in successive weekly snapshots of ${p.name}'s TVL. Cost: the $${capital} stays committed for the window. Time: ${hold} days.`,
    `Check ${p.name}'s own points, rewards or governance page from its official site and note what the wallet has earned; join one governance vote if it holds one. Cost: nothing to check; never pay anyone to claim for you. Time: 15 minutes.`,
    `When you decide to stop, withdraw in one transaction, record the wallet, dates and hashes in a farm log, and keep the log with the seed backup. Cost: about ${money(gas * 2)} of exit gas. Time: 15 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 597)}...` : s));
}

// ---------------------------------------------------------------------------
// The board and the dashboard's data.
// ---------------------------------------------------------------------------

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peers: number;
    momentum: number;
    maturity: number;
    reach: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact row: everything the page renders, farm plan included. */
export interface PageRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  peer_multiple: number;
  peers: number;
  momentum: number;
  maturity: number;
  reach: number;
  farm_steps: string[];
}

/** A trading protocol in the comp set, as the page needs it. */
export interface CompRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
}

/** Everything data.js hands the page. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  weights: Weights;
  global_multiple: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  comp_size: number;
  rows: PageRow[];
  comps: CompRow[];
  categories: { name: string; multiple: number; peers: number; board_rows: number }[];
}

/** Rank every rankable pre-token protocol, strongest implied value first. */
export function buildBoard(snapshot: Snapshot, w: Weights = WEIGHTS): { board: BoardRow[]; comps: CompTable } {
  const comps = compTable(snapshot, w);
  const onWatchlist = new Set(snapshot.watchlist);
  const scored = snapshot.protocols
    .filter(isRankable)
    .map((p) => ({ p, s: score(p, snapshot.as_of, comps, w) }));
  scored.sort((a, b) => b.s.implied_value_usd - a.s.implied_value_usd || (a.p.slug < b.p.slug ? -1 : 1));
  const board = scored.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    age_days: s.age_days,
    watchlist: onWatchlist.has(p.slug),
    implied_value_usd: s.implied_value_usd,
    model: {
      peer_multiple: s.peer_multiple,
      peers: s.peers,
      momentum: s.momentum,
      maturity: s.maturity,
      reach: s.reach,
    },
    farm_steps: farmPlan(p, s.age_days),
  }));
  return { board, comps };
}

/** The page's dataset: the board, the comp set, and the category table behind both. */
export function buildRadar(snapshot: Snapshot, w: Weights = WEIGHTS): { board: BoardRow[]; radar: RadarData } {
  const { board, comps } = buildBoard(snapshot, w);
  const compRows: CompRow[] = snapshot.protocols
    .filter(isComp)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      multiple: round4(clamp(p.mcap_usd! / p.tvl_usd, w.winsor_lo, w.winsor_hi)),
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd);
  const rowsOnBoard = new Map<string, number>();
  for (const r of board) {
    const key = r.category ?? 'Uncategorised';
    rowsOnBoard.set(key, (rowsOnBoard.get(key) ?? 0) + 1);
  }
  const categories = [...comps.by_category.entries()]
    .map(([name, v]) => ({ name, multiple: round4(v.multiple), peers: v.peers, board_rows: rowsOnBoard.get(name) ?? 0 }))
    .sort((a, b) => b.multiple - a.multiple);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    weights: w,
    global_multiple: round4(comps.global_multiple),
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length,
    comp_size: compRows.length,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      age_days: r.age_days,
      watchlist: r.watchlist,
      implied_value_usd: r.implied_value_usd,
      peer_multiple: r.model.peer_multiple,
      peers: r.model.peers,
      momentum: r.model.momentum,
      maturity: r.model.maturity,
      reach: r.model.reach,
      farm_steps: r.farm_steps,
    })),
    comps: compRows,
    categories,
  };
  return { board, radar };
}

/** Read a snapshot's text into the shape the model scores, or say why not. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string' || o.source.length === 0) throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no whole-dollar floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`protocol ${i} lacks a slug, a name or a TVL`);
    }
    const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    const str = (x: unknown): string | null => (typeof x === 'string' ? x : null);
    return {
      slug: p.slug,
      name: p.name,
      category: str(p.category),
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: num(p.change_7d),
      mcap_usd: num(p.mcap_usd),
      listed_at: str(p.listed_at),
      gecko_id: str(p.gecko_id),
      symbol: str(p.symbol),
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why this board fails the gate, or null: coverage, ranks, order, spread, steps, values. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set<string>();
  for (const r of board) {
    if (slugs.has(r.slug)) return `slug ${r.slug} appears twice`;
    slugs.add(r.slug);
  }
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `row ${i} carries rank ${r.rank}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000)
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `${r.slug} outranks the row above it on value`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd)
    return 'every row shares one implied value: a board that ranks nothing by value is not a ranking';
  return null;
}

/** data.js: the page's whole dataset as one assignment, no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
