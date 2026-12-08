# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/lulutjati/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/lulutjati/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Launch Radar** — a pre-token protocol radar. It reads the sealed DefiLlama snapshot (758 protocols, 40 on the watchlist) and ranks every rankable protocol that records no token — 226 of them — by an implied token value, with a concrete farm plan for each.

The value model is a peer-multiple model built only from the snapshot's own figures: a protocol's TVL is priced at its category's market multiple (the median market-cap/TVL of already-trading peers, winsorized and shrunk toward the global median), then adjusted for seven-day TVL momentum, for how long the protocol has run with no token, and for chain reach. No protocol name is special-cased. Protocols whose token already trades are never ranked — they are the comp set, shown apart in the dashboard's Live comps view.

The dashboard is a dark, dense terminal: a sortable, filterable board (search, category, chain, watchlist-only), a per-protocol detail view with the full arithmetic of its implied value and its seven-step farm plan (each step with a cost and a time), the live comp set, and a model lab where the model's weights can be moved to re-rank the board live.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

That writes `out/board.json` (the ranked board), `out/data.js`, `out/dashboard/` (open `index.html` from a static server rooted at `out/` — the page reads `../data.js`) and `out/dossier.json`. Node 22.18+, standard library only, no network.

## Layout

- `main.ts` — the entry program: snapshot in, board + dashboard data + dossier out.
- `lib/model.ts` — the peer-multiple model, farm-plan generator, board builder and gate self-check.
- `dashboard/` — the static page (`index.html`, `app.css`, `app.js`); the model is restated in `app.js` so any row can be re-derived in the browser.
- `screenshots/` — three renders of the dashboard's own code: the board, a protocol detail, a filtered board.
- `vendor/makefun-board.ts` — the make.fun dossier library, vendored unchanged.

## License

MIT — see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
