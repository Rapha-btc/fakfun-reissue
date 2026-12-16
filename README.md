# fakfun-reissue

Data and scripts for reissuing FAKFUN after the `sbtc-fakfun-amm-lp-v1` drain (first drain loop: block 9,642,398,
2026-12-03 12:40:46 UTC). Post-mortem: https://fak.fun/post-mortem

The plan:
1. **Reissue** a new FAKFUN to holders, 1:1, hackers, pools and white-hat bots excluded. LP holders are credited with
   their share of each pool's FAKFUN; burnt LP is not.
2. **Re-entry** for everyone who sold after the drain started (same deal for all, Rapha's wallets included): each
   seller may buy back, once, exactly the FAKFUN they sold for exactly what they received (sats, or STX for sells that
   went to the Bitflow STX pool).
3. Seed a fixed pool (faktory-pool-v3) with the recovered sats.

## Files

| Path | What |
|---|---|
| `scripts/snapshot.mjs` | Holders now (Hiro holders API) + LP credits |
| `scripts/snapshot-predrain.mjs` | Holders at block 9,642,397 (`/balances?until_block=`) + LP credits |
| `scripts/resolve-sells.mjs` | Every sell after the drain started, resolved to the real seller (tx sender, not the router) with its net FAKFUN out and sats / STX in |
| `snapshot/` | Outputs |

The sell list starts from the fak.fun backend trade index (`snapshot/db-sells.json`), which can miss blocks:
it still needs a full cross-check against chain events.

## Single-sided sBTC entry (FAKFUN only)

`contracts/reference/rock-single-faktory.clar` is the mainnet source of
`SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.rock-single-faktory` (block 8,895,371, our newest single-sided
contract): users deposit sBTC, the provider supplies the token side. `contracts/fakfun-single-faktory.clar`
starts as an exact copy; every change for FAKFUN on faktory-pool-v3 shows as a diff against the reference.
