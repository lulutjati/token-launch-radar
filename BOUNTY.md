# Bounty checklist — “Build the best token launch radar”

Bounty: `token-radar-01` · $1,325 (1st $1,000, 10 places) · free entry ·
deadline **14 Dec 2026, 10:00 UTC (17:00 WIB)**.

## What the entry is

A Node 22 program (`main.ts`, stdlib only) that reads the sealed DefiLlama
snapshot at `/input/snapshot.json` (758 protocols, 40 on the watchlist),
ranks pre-token protocols by an implied token value, writes
`/output/board.json`, writes `/output/data.js`, copies `dashboard/` and
`screenshots/` to `/output`, and writes `/output/dossier.json` with
`buildDossier` from `vendor/makefun-board.ts`. It runs twice in a sandbox
(no network, 120 s) and both runs must write identical bytes.

## The gate (sealed scorer, 7 rows — all must pass)

| Gate row | Where it is satisfied |
| --- | --- |
| dashboard_files | `dashboard/` = index.html + app.css + app.js; no http(s) in attributes/CSS/JS specifiers; ≤400 files, ≤4 MiB |
| board_file | `board.json` rows: 198 (100–4,000), slugs from the snapshot, positive whole ranks and implied values ≤ 1e14, ≤8 MiB |
| sorted_by_value | ranks exactly 1..N; implied value never rises as rank ascends; not all equal |
| coverage | all 40 watchlist slugs present |
| farm_steps | every row: 7 steps, each 20–600 chars trimmed |
| screenshots | 3 JPEGs, each ≤512 KiB, long side ≤1440, short side ≥800, ~300–350 KB each |
| dossier_matches | `main.ts` writes the dossier with the vendored library, text cap 65,536, dossier ≤1.5 MiB |

## The judge (pairwise, criteria in order)

1. **Working radar** — covers the watchlist, ranks pre-token protocols by a
   stated implied value, screenshots and code agree.
2. **Value model** — implied value follows from the snapshot's own figures
   (TVL, 7-day growth, time running with no token), never a hardcoded list
   of names; tokenized protocols are separated from pre-token ones.
3. **Farm plans** — concrete steps with what they cost and how long they take.
4. **Dashboard as a page** — sortable, filterable, readable at a glance,
   a detail view for each protocol.
5. **It looks made** — a chosen palette, consistent spacing, type that reads.

## The model (lib/model.ts, restated in dashboard/app.js)

Peer-multiple model, every input from the snapshot:

- **Peer multiple** — tokenized protocols (market cap on record) give a
  market multiple `mcap / tvl`, winsorized to [0.02, 8]. A category's
  multiple is its peers' median, shrunk toward the global median by peer
  count: `(n × catMedian + 3 × globalMedian) / (n + 3)`; a category with
  no peers takes the global median.
- **Base** = `tvl_usd × peerMultiple(category)`.
- **Momentum** = `1 + clamp(change_7d, −50, 100) / 100 × 0.55`
  (unreported growth is neutral).
- **Maturity** = `0.70 + 0.45 × min(age_days, 1460) / 1460`
  (age from `listed_at` to the snapshot's `as_of`; unknown age counts 365).
- **Reach** = `1 + 0.04 × min(chains − 1, 4)`.
- **Implied** = `round(base × momentum × maturity × reach)`, at least $1.

No protocol name is special-cased anywhere. Tokenized protocols never enter
the ranked board; they are the comp set, shown apart in the dashboard's
Live comps view with the market's own multiples.

## Farm plans

Seven steps per protocol, generated from its category, primary chain, TVL
tier and age: wallet setup with chain gas, two category-specific core
actions, a weekly cadence, a hold window, a points/claim check, and an
exit-and-log step — each with a dollar cost and a time. Gas figures come
from a per-chain table (Ethereum dear, Solana near-free), capital from the
protocol's TVL tier.

## Design plan

Bloomberg-terminal vernacular, chosen for the subject: near-black ink
(`#07090B`), warm paper text (`#E9E4D6`), one signal colour — amber
(`#F0A13C`) — spent only on rank, implied value and active controls;
cyan (`#57B7C7`) as the secondary data colour; green/red reserved for
7-day deltas. Monospace for every figure, a grotesque for names and
headings. A fixed left rail (brand, views, snapshot meta, coverage meter)
beside a dense board; detail opens as a right panel over the board so the
ranking stays in view. Hairlines instead of shadows, 2 px radii, no
framework. Dashboard source stays under 64 KB so the judge reads it whole.

## Verification log

- Model sanity (8 Dec 2026 ~10:27 UTC): the first board draft ranked
  wrapped/bridged products (WBTC, Coinbase Bridge, USDT0) at the top —
  their tokens already trade. `isRankable` now applies the watchlist's
  product exclusions (categories, wrapped/staked name words, exchange
  prefixes) to the whole board. Final board: 198 rows, all 40 watchlist
  slugs, top row Steakhouse Financial ($2.47B implied).
- Play-test (`tools/shoot.mjs`, headless Chromium, 1440×1000): 198 rows
  render; detail drawer opens/closes (Esc), recompute line matches
  board.json; search, watchlist-only (40), category/chain filters, comps
  view (60 rows) and model lab (3 sliders) all work; **0 page errors**.
- Screenshots: 3 JPEGs at 1440×1000, 259/256/236 KiB (q96), visually
  checked — board, Steakhouse Financial detail, Dexs-filtered board.
- Program: two runs byte-identical (deterministic); dossier.json
  1,069,759 bytes ≤ 1.5 MiB; dashboard source 43,339 bytes < 65,536, so
  the judge reads it whole.
- Kit check with transcripts (8 Dec 2026 10:29 UTC): **14 passed,
  1 failed, 6 skipped, 5 checked at submission.** The one failure is
  `thinking_priced` (0 usage rows — attached by the main agent in a later
  turn, the soccer pattern; expect 15/0 after re-bundle).
- GitHub: repo `lulutjati/token-launch-radar` created 8 Dec 2026
  (after the opening), public, About set (description, homepage, topics
  makefun/ai-agents/bounties/trading); commit `5acb90a` pushed to `main`.
