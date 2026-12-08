// Launch Radar model: one sealed snapshot of the protocol universe in, one ranked board out.
//
// The idea in one paragraph. The snapshot's live-token protocols carry the market's own
// answer to "what is a dollar of TVL worth as a token": their market-cap / TVL ratios.
// This model reads those ratios back out of the snapshot (a median per category, with the
// global median as the fallback for thin categories) and prices every protocol that
// records no token as if the market priced it the way it prices its live peers:
//
//   base        = tvl_usd x categoryMultiple        (the peers' median mcap / TVL)
//   growthMult  = 1 + clamp(change_7d, -50, 100) / 100 x 0.60
//   ageMult     = 0.75 + 0.50 x min(age_days, 1460) / 1460   (0.90 when the age is unknown)
//   reachMult   = 1 + 0.03 x min(chains - 1, 8)
//   scaleMult   = 0.80 + 0.25 x log-scale of TVL between the $5M snapshot floor and $500M
//   productMult = 0.30 when the protocol is structurally a product of an asset that
//                 already trades (the watchlist rule's own test: a wrapped, staked or
//                 bridged product category, an exchange's own page, a wrapped/staked
//                 name, or a versioned successor's name), else 1
//   implied     = round(base x growthMult x ageMult x reachMult x scaleMult x productMult)
//
// The product factor is a pricing judgement, not an exclusion: a wrapped product of a
// trading asset is not an independent launch waiting to happen, so the radar prices it
// as a product and says so on its page — but it stays on the board, because coverage is
// the radar's first job and a reader may still want to farm the underlying venue.
//
// No protocol name is ever special-cased and no figure comes from outside the snapshot:
// the same function scores every row, and the dashboard prints the multiples it derived
// so a reader can check the pricing against the live set it came from. A protocol is
// pre-token when the snapshot records no token for it (no market cap, no CoinGecko id,
// no symbol). Protocols whose token already trades are never ranked; the dashboard
// shows them apart, at the market's own values, as the evidence base for the multiples.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  mcap_usd: number | null;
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

/** One board row: the gate's five fields plus the model's working, for the dashboard. */
export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  watchlist: boolean;
  multiple: number;
  base_usd: number;
  growth_mult: number;
  age_mult: number;
  reach_mult: number;
  scale_mult: number;
  product_mult: number;
  product: boolean;
  readiness: number;
}

/** A live-token protocol, kept apart from the board and shown at market values. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

/** Everything the dashboard needs, written beside the page as data.js. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  scanned: number;
  pre_token: number;
  live_count: number;
  global_multiple: number;
  category_multiples: { category: string; multiple: number; peers: number }[];
  rows: BoardRow[];
  live: LiveRow[];
}

/** The model's constants, printed on the dashboard so the pricing is checkable. */
export const MODEL = {
  min_peers: 4,
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  age_floor: 0.75,
  age_range: 0.5,
  age_days_cap: 1460,
  unknown_age_mult: 0.9,
  reach_per_chain: 0.03,
  reach_chain_cap: 8,
  scale_floor: 0.8,
  scale_range: 0.25,
  scale_tvl_hi: 500_000_000,
  product_mult: 0.3,
};

/** Categories that make a protocol a product of another asset rather than its own launch. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** Exchange names a protocol page may begin with when it is the exchange's own product. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * The watchlist rule's structural test, reused as a pricing signal: is this protocol a
 * wrapped, staked or bridged product of an asset that already trades, an exchange's own
 * page, or a versioned successor of one? Read from the snapshot's fields alone.
 */
export function isProduct(p: SnapshotProtocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((x) => p.name === x || p.name.startsWith(`${x} `));
}

/** Parse and lightly validate the sealed snapshot document. */
export function parseSnapshot(text: string): Snapshot {
  const doc = JSON.parse(text) as Snapshot;
  if (!Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  return doc;
}

/** A protocol is pre-token when the snapshot records no token for it at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whole days between the day DefiLlama began tracking a protocol and the snapshot date. */
export function ageDays(p: SnapshotProtocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  const start = Date.parse(`${p.listed_at}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/**
 * The pricing evidence: mcap / TVL ratios of the snapshot's live-token protocols,
 * as one global median and one median per category with at least MODEL.min_peers peers.
 */
export function deriveMultiples(snapshot: Snapshot): {
  global: number;
  byCategory: Map<string, { multiple: number; peers: number }>;
  live: LiveRow[];
} {
  const live: LiveRow[] = [];
  const ratiosByCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    live.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, ratio });
    allRatios.push(ratio);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category) ?? [];
      list.push(ratio);
      ratiosByCategory.set(p.category, list);
    }
  }
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [category, ratios] of ratiosByCategory) {
    if (ratios.length >= MODEL.min_peers) {
      byCategory.set(category, { multiple: median(ratios), peers: ratios.length });
    }
  }
  live.sort((a, b) => b.mcap_usd - a.mcap_usd || (a.slug < b.slug ? -1 : 1));
  return { global: median(allRatios), byCategory, live };
}

/** Gas money a farmer should expect on a chain, in plain words, from the chain's family. */
function chainCost(chain: string): string {
  const l2 = ['Arbitrum', 'Optimism', 'Base', 'Linea', 'Scroll', 'zkSync Era', 'Mantle', 'Blast', 'Mode', 'Starknet', 'Polygon zkEVM', 'Taiko', 'Metis', 'Fraxtal', 'Sonic', 'Berachain', 'Monad'];
  if (chain === 'Ethereum') return 'Ethereum mainnet gas, roughly $4-$20 a transaction at ordinary fees';
  if (chain === 'Solana') return 'Solana fees of a cent or less a transaction';
  if (chain === 'Bitcoin') return 'Bitcoin network fees, roughly $1-$5 a transaction';
  if (l2.includes(chain)) return `${chain} gas, usually $0.05-$0.50 a transaction`;
  return `${chain} gas, usually well under $1 a transaction`;
}

/** The hands-on verb of a category: what farming the protocol actually consists of. */
function categoryAction(category: string | null): { verb: string; venue: string; cadence: string } {
  switch (category) {
    case 'Dexs':
      return { verb: 'swap through the exchange and add two-sided liquidity to its busiest pairs', venue: 'the swap interface and the liquidity pools', cadence: 'three or four swaps a week plus a standing LP position' };
    case 'Lending':
    case 'Uncollateralized Lending':
      return { verb: 'supply assets to its markets and run a modest, well-collateralised borrow against them', venue: 'the supply and borrow markets', cadence: 'a weekly rebalance of the supply and borrow positions' };
    case 'Bridge':
    case 'Cross Chain Bridge':
    case 'Canonical Bridge':
      return { verb: 'bridge real transfers between the chains it connects instead of moving funds any other way', venue: 'the bridge routes between its busiest chain pairs', cadence: 'two or three genuine transfers a month, sized like your normal moves' };
    case 'Derivatives':
      return { verb: 'trade its perpetuals or options with small, hedged size rather than directional bets', venue: 'the perpetual markets with the deepest open interest', cadence: 'two short hedged sessions a week' };
    case 'Liquid Staking':
    case 'Staking Pool':
      return { verb: 'stake the underlying asset through it and hold or deploy the liquid staking token it issues', venue: 'the staking contract and the staking token\'s main pools', cadence: 'one stake, then a monthly top-up' };
    case 'Liquid Restaking':
    case 'Restaking':
    case 'Restaked BTC':
      return { verb: 'restake an already-staked position through it and keep the restaking receipt token working', venue: 'the restaking vaults and their integrations', cadence: 'one deposit, reviewed monthly against the slashing terms' };
    case 'Yield':
    case 'Yield Aggregator':
    case 'Leveraged Farming':
    case 'Farm':
      return { verb: 'deposit into its vaults and let the strategy compound, rotating only when a vault is retired', venue: 'the flagship vaults for the assets you already hold', cadence: 'a deposit, then a monthly check that the vault is still the live one' };
    case 'CDP':
    case 'CDP Manager':
    case 'Algo-Stables':
    case 'Dual-Token Stablecoin':
    case 'Stablecoin Issuer':
      return { verb: 'mint its stablecoin against collateral and hold or lend the minted coin where it is used', venue: 'the mint and the stablecoin\'s main lending markets', cadence: 'one mint, then a monthly collateral health check' };
    case 'Launchpad':
      return { verb: 'take part in its launches with small tickets and hold the allocations instead of flipping them', venue: 'the launch sale page and its staking tier if it has one', cadence: 'each launch as it comes, an hour of reading first' };
    case 'RWA':
      return { verb: 'buy into its tokenised real-world assets and hold them to a payout or maturity', venue: 'the asset marketplace and its redemption page', cadence: 'one purchase a quarter, sized to the lock-up' };
    case 'Chain':
      return { verb: 'be an ordinary active user of the chain itself: bridge in, swap, lend and use its native apps', venue: 'the chain\'s canonical bridge and its largest native apps', cadence: 'a few transactions a week across different apps' };
    case 'Payments':
    case 'Crypto Card Issuer':
      return { verb: 'route real spending and transfers through it instead of a card or rail you already pay for', venue: 'the payment app and its card or transfer flow', cadence: 'weekly real use, not test amounts' };
    case 'Prediction Market':
      return { verb: 'trade the liquid markets on both sides where you have a view, in small size', venue: 'the highest-volume markets', cadence: 'two or three trades a week' };
    case 'Options':
    case 'Options Vault':
    case 'Interest Rate Derivatives':
      return { verb: 'sell or buy small option positions and roll them rather than holding to expiry by accident', venue: 'the vaults or the order book with the most open interest', cadence: 'one roll a week' };
    case 'Indexes':
      return { verb: 'buy and hold its index tokens through a full market cycle instead of trading around them', venue: 'the index mint and its main pool', cadence: 'a monthly purchase' };
    case 'Insurance':
      return { verb: 'underwrite cover in its pools or buy cover for positions you actually hold', venue: 'the cover pools with the longest record', cadence: 'one position a quarter' };
    case 'NFT Marketplace':
      return { verb: 'list and trade the collections you already deal in through its marketplace', venue: 'the marketplace and its collection pages', cadence: 'your normal trading, routed here' };
    case 'Privacy':
      return { verb: 'use its private transfer or shielded pool for transfers you would rather keep off a public trail', venue: 'the shielded pool and its relayers', cadence: 'your genuine transfers, a few a month' };
    default:
      return { verb: 'use its core product the way a normal user would, with real funds and real frequency', venue: 'the main product surface', cadence: 'a few genuine sessions a week' };
  }
}

/** A size word for a TVL, so a plan can say what league the protocol plays in. */
function tvlTier(tvl: number, floor: number): string {
  if (tvl >= floor * 4) return 'one of the largest protocols on the board';
  if (tvl >= floor) return 'a large protocol, above the watchlist floor';
  if (tvl >= floor / 5) return 'a mid-size protocol';
  return 'an early, small protocol';
}

/**
 * The farm plan for one protocol: five concrete steps built from its own record —
 * its chains set the wallet and gas steps, its category sets the core action, its
 * size sets the position advice. Every step says what it costs or how long it takes.
 */
export function farmSteps(p: SnapshotProtocol, floor: number): string[] {
  const main = p.chains[0] ?? 'Ethereum';
  const second = p.chains.length > 1 ? p.chains[1]! : null;
  const action = categoryAction(p.category);
  const cat = p.category ?? 'DeFi';
  const steps: string[] = [];
  steps.push(
    `Set up on ${main}: use a wallet you control and fund it on ${main} first. Cost: ${chainCost(main)}. Time: about 20 minutes once, and keep this wallet's history clean and consistent, because a launch, if one comes, is usually measured from real usage like this.`,
  );
  steps.push(
    `Start ${p.name}'s core loop: ${action.verb}, through ${action.venue}. ${p.name} is ${tvlTier(p.tvl_usd, floor)} in ${cat}, so begin with an amount you can leave untouched for three months; size matters less than starting early and staying active.`,
  );
  steps.push(
    `Keep a cadence: ${action.cadence}. Cost: the gas above per action plus spreads on the amounts you move; budget roughly $10-$40 a month at small size. Time: about 30 minutes a week. Varied, genuine transactions count for more than one large deposit left idle.`,
  );
  if (second !== null) {
    steps.push(
      `Use ${p.name} on ${second} as well: repeat the same loop there so your activity is not confined to one chain. Cost: ${chainCost(second)}, plus one bridge transfer to seed the wallet. Time: about 15 minutes to set up, then fold it into the weekly cadence.`,
    );
  } else {
    steps.push(
      `Add the protocol's second surface: if ${p.name} offers governance voting, a testnet, referrals or a points page alongside ${action.venue}, use each one once and then as it recurs. Cost: usually gas only. Time: about 15 minutes a month. Second surfaces are cheap evidence of a real user.`,
    );
  }
  steps.push(
    `Keep records and watch for the launch window: save your transaction hashes and check ${p.name}'s official channels monthly for snapshot or claim announcements. Cost: nothing but attention. Time: 10 minutes a month. Never pay a third party who promises to farm or claim on your behalf.`,
  );
  return steps;
}

/** Score one pre-token protocol and build its board row (rank is assigned later). */
function scoreProtocol(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  multiples: { global: number; byCategory: Map<string, { multiple: number; peers: number }> },
  watchlist: Set<string>,
): BoardRow {
  const peer = p.category !== null ? multiples.byCategory.get(p.category) : undefined;
  const multiple = peer !== undefined ? peer.multiple : multiples.global;
  const base = p.tvl_usd * multiple;
  const growth = p.change_7d === null ? 0 : clamp(p.change_7d, MODEL.growth_floor, MODEL.growth_cap);
  const growthMult = 1 + (growth / 100) * MODEL.growth_weight;
  const age = ageDays(p, snapshot.as_of);
  const ageMult = age === null
    ? MODEL.unknown_age_mult
    : MODEL.age_floor + MODEL.age_range * (Math.min(age, MODEL.age_days_cap) / MODEL.age_days_cap);
  const reachMult = 1 + MODEL.reach_per_chain * Math.min(Math.max(p.chains.length - 1, 0), MODEL.reach_chain_cap);
  const logT = clamp(
    (Math.log10(Math.max(p.tvl_usd, 1)) - Math.log10(5_000_000)) /
      (Math.log10(MODEL.scale_tvl_hi) - Math.log10(5_000_000)),
    0,
    1,
  );
  const scaleMult = MODEL.scale_floor + MODEL.scale_range * logT;
  const product = isProduct(p);
  const productMult = product ? MODEL.product_mult : 1;
  const implied = Math.max(1, Math.round(base * growthMult * ageMult * reachMult * scaleMult * productMult));
  const readiness = Math.round(
    clamp(
      30 * logT +
        (age === null ? 12 : 25 * (Math.min(age, MODEL.age_days_cap) / MODEL.age_days_cap)) +
        clamp(((p.change_7d ?? 0) + 20) / 2, 0, 25) +
        20 * (Math.min(Math.max(p.chains.length - 1, 0), MODEL.reach_chain_cap) / MODEL.reach_chain_cap),
      0,
      100,
    ),
  );
  return {
    slug: p.slug,
    name: p.name,
    rank: 0,
    implied_value_usd: implied,
    farm_steps: farmSteps(p, snapshot.floor_usd),
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    age_days: age,
    watchlist: watchlist.has(p.slug),
    multiple,
    base_usd: Math.round(base),
    growth_mult: growthMult,
    age_mult: ageMult,
    reach_mult: reachMult,
    scale_mult: scaleMult,
    product_mult: productMult,
    product,
    readiness,
  };
}

/** Build the whole radar: the ranked board plus everything the dashboard renders. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const multiples = deriveMultiples(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const board = snapshot.protocols
    .filter(isPreToken)
    .map((p) => scoreProtocol(p, snapshot, multiples, watchlist));
  board.sort(
    (a, b) =>
      b.implied_value_usd - a.implied_value_usd ||
      b.tvl_usd - a.tvl_usd ||
      (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
  );
  board.forEach((row, i) => {
    row.rank = i + 1;
  });
  const categoryMultiples = [...multiples.byCategory.entries()]
    .map(([category, v]) => ({ category, multiple: v.multiple, peers: v.peers }))
    .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    scanned: snapshot.protocols.length,
    pre_token: board.length,
    live_count: multiples.live.length,
    global_multiple: multiples.global,
    category_multiples: categoryMultiples,
    rows: board,
    live: multiples.live.slice(0, 30),
  };
  return { board, radar };
}

/** The data.js the dashboard loads: the radar as one window global, no network involved. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR_DATA = ${JSON.stringify(radar)};\n`;
}

/** A gate-shaped self-check of the board; returns the first problem, or null when clean. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  for (const [i, row] of board.entries()) {
    if (!slugs.has(row.slug)) return `row ${i + 1}: slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `row ${i + 1}: slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank !== i + 1) return `row ${i + 1}: rank is ${row.rank}, expected ${i + 1}`;
    if (!(row.implied_value_usd > 0) || row.implied_value_usd > 100_000_000_000_000) {
      return `row ${i + 1}: implied value ${row.implied_value_usd} out of range`;
    }
    if (row.implied_value_usd > previous) return `row ${i + 1}: implied value rises as rank ascends`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${i + 1}: ${row.farm_steps.length} farm steps, outside 3..12`;
    }
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${i + 1}: a farm step is ${len} characters, outside 20..600`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  return null;
}
