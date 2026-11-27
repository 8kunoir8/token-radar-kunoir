# Model — kunoir-1

A token launch radar for make.fun bounty token-radar-01. Snapshot: DefiLlama
protocols endpoint (`https://api.llama.fi/protocols`), fetched
2026-11-14T01:18:33Z, as of 2026-11-14, floor $50,000,000, 758 protocols.

## Who counts as pre-token

A protocol records no token when its market cap, its CoinGecko id and its
symbol are all null — 342 of the 758. "Records no token" is the claim, never
"has no token": the record may simply not carry one.

## Integrity strip — what is left out of the board

145 pre-token protocols are excluded from ranking because they are a wrapped,
staked, bridged or exchange product of a token that already trades. The rule,
applied to the name and category only — never to a hardcoded name list:

- the category contains "Bridge" in any form, or is Liquid Staking, Liquid
  Restaking, Restaked BTC or CEX;
- the name contains the whole word "wrapped", "staked" or "staking";
- the name begins with Binance, Coinbase, Bybit, Kraken, Bitget, OKX,
  Bitfinex or Gemini;
- the name ends in a version marker (V2, v3, 2.0, …).

That leaves 197 rankable protocols, including all 40 on the watchlist. The
416 protocols that already record a token are set aside at their market
values, in a separate Live view, and never enter the ranked board. A narrower
rule (CEX + versioned names only) would wrongly rank WBTC ($7.9B, Bridge),
Binance staked ETH ($7.4B, Liquid Staking), Coinbase Bridge and USDT0 as
launches. The dashboard lists every excluded protocol with its reason.

## Valuation

```
implied value = TVL × category multiple × growth × maturity × token odds
```

Every term is fitted from the snapshot at run time; no protocol name is ever
special-cased.

- **Category multiple.** Median market-cap/TVL ratio of the live-token peers
  in the protocol's category, winsorised to 0.005–5.0, then shrunk toward
  the global median (0.205) with weight k=4:
  `(n × median + 4 × 0.205) / (n + 4)`. A category with one peer cannot set
  its own multiple. Categories with no live peers fall back to the global
  median.
- **Token odds.** The category's share of protocols that already have a
  token, shrunk toward the global share (0.549) with the same k=4, bounded
  0.15–0.90. It is an expected value, not a prediction that a token will
  launch, and never a claim about when.
- **Growth.** 7-day TVL change, clamped to −60%…+120%, weight 0.5:
  `1 + (growth/100) × 0.5`. A null 7-day change counts as 0.
- **Maturity.** `0.6 + min(age, 1095)/1095 × 0.4`, where age is days from
  `listed_at` to the snapshot date. Unknown age uses the pre-token median
  age computed at run time (513 days), not a fixed guess.

## Held-out tests

Measured on the snapshot's live peers (95 with a market cap, a TVL and a
listing date). The starter baseline is the kit's fixed 0.25 multiple plus
the same growth and maturity shapes.

| Test | Starter | kunoir-1 |
|---|---|---|
| Leave-one-out, median \|log10 error\| (n=95) | 0.665 | **0.562** |
| Walk-forward, median \|log10 error\| (train listed before 2025-01-01, n=64; test after, n=31) | 0.719 | **0.643** |
| Walk-forward, Spearman rank correlation | 0.229 | **0.250** |
| Walk-forward, predictions within 5× of actual | 15/31 | **16/31** |
| Token odds: category token-share predicts has-token, AUC (142,272 pairs) | — | **0.722** |

Tried and dropped: chain diversity (count of chains, log-scaled). It made the
leave-one-out test worse, 0.562 → 0.611, with no walk-forward gain, so it is
not in the model.

## Farm plans

Seven steps per protocol, each with a cost and a time: a fresh wallet, the
category-specific main action (supply, provide liquidity, bridge, stake,
deposit margin, fund a market, deposit into a vault, mint, buy cover, or a
plain deposit), one qualifying action a week, a hold of 30–60 days by age
(under 180 days: 60; under 365: 45; older: 30; unknown: 45), claim only from
the protocol's own published link, revoke unused approvals, unwind in stages.

Capital by TVL tier: ≥$1B $250, ≥$100M $150, ≥$10M $100, otherwise $50.
Gas is costed at $1 a transaction on a cheap chain: $3 first, $2 to set up,
$1 a week, $1 to revoke, $1 to unwind. Opportunity cost is 5% a year on the
locked capital over the hold.

The verdict is a net dollars-per-hour: expected gain minus gas minus
opportunity cost, divided by the hours the plan takes. Expected gain assumes
a launch puts 5% of its implied value into a farmer pool, and one farmer's
slice of that pool is their capital divided by the protocol's TVL. That
assumption is stated on the dashboard and here, and it is illustrative, never
a promise of any payout.

The honest result: at $50–$250 a position, the pro-rata slice of a 5% pool is
smaller than gas on every ranked row, so every verdict on this board is
"does not pay for its time — farm it only if you use the protocol anyway".

## Reproducibility

`main.ts` reads only the snapshot, the clock, the network and randomness
never enter the model. Two runs write byte-identical `board.json`, `data.js`
and `dossier.json`.

## Files

- `main.ts` — Node 22 entrypoint, standard library only.
- `lib/model.ts` — the model, the farm plans and the board build.
- `vendor/makefun-board.ts` — the vendored make.fun dossier library, unchanged.
- `dashboard/` — `index.html` (model, held-out table and integrity strip as
  static text), `app.css`, `app.js` (renders the board, live and excluded
  views from `data.js`).
- `screenshots/` — board, detail, filtered views.
