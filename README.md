# Launch Radar — token launch radar

[![make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/g3220415394-ship-it/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/g3220415394-ship-it/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for the make.fun **Token launch radar** bounty: [token-radar-01 on make.fun](https://make.fun/bounty/token-radar-01).

Launch Radar ranks every protocol in the sealed DefiLlama snapshot that records no token yet — all 342 of them, including the full 40-protocol watchlist — by an implied value, and hands the reader a concrete farm plan for each one.

## The model

No multiples are chosen by hand. The snapshot's live-token protocols carry the market's own pricing of TVL, so the model reads it back:

```
implied = TVL × category multiple × growth × age × reach × scale × product
```

- **Category multiple** — the median market-cap / TVL of the snapshot's live-token protocols in the same category (the global median, ×0.169, where a category has fewer than four live peers).
- **Growth** — the 7-day TVL change, clamped to −50%…+100% and weighted 0.60.
- **Age** — how long the protocol has been tracked with no token (up to four years).
- **Reach** — the number of chains it is live on.
- **Scale** — its TVL tier between the $5M snapshot floor and $500M, on a log scale.
- **Product** — a protocol that is structurally a product of an asset that already trades (a wrapped, staked or bridged product, an exchange's own page, a versioned successor — the watchlist rule's own test) is priced at 0.30× as a product, not as an independent launch, and tagged PRODUCT on the board. It stays ranked: coverage comes first.

The same function prices every row; no protocol name is special-cased. Each protocol's dashboard page shows its full step-by-step pricing, and the live-token set the multiples came from is printed on the board as the evidence base.

## The dashboard

A static page with no network and no framework: the ranked board with search, category and chain filters, five sort orders and a watchlist toggle; a detail page per protocol with its pricing breakdown and a five-step farm plan (each step states what it costs and how long it takes, built from the protocol's own chains and category); and the already-trading table the pricing derives from.

## Running it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

`main.ts` (Node 22, standard library only) writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` to the output directory, deterministically — the same snapshot always writes the same bytes.
