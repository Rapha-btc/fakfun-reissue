# Audit bounty mxqt7wic: triage and decisions

Bounty: https://aibtc.com/bounties/mxqt7wic65d6d1035745 (11,000 sats, closes 2026-12-23 23:59 UTC), on `a34cc8c`.
56 entries as of 2026-12-20. Most repeat the same deploy bug; the list below keeps each issue once, credited to its
first reporter.

## Fixed

| # | Issue | First reported | Decision / fix |
|---|---|---|---|
| 1 | The holder snapshot was to be retaken right before deploy, after the re-entry, while the drained Charisma pool still trades (725M FAKFUN for ~163k sats): ~50,000 sats buy ~170M old FAKFUN, reissued 1:1 | `mxr0tklk` (SP51PHZA8…) | Snapshot is **final at block 9,739,963** (README, `scripts/snapshot.mjs`, reissue page). FAKFUN bought after it gets nothing. Contracts already used it. |
| 2 | Token deploy fails when enough sellers buy back: holders 278.48M + sellers up to 574.65M + the FAKFUN pairing their sats at the pre-hack price exceed 1,000M (the 9 largest sellers with the rescue are enough) | `mxqtd2d0` (Iskander) | `reenter` refuses a seller (`u412`) once holders + sellers in + `fakfun-for-sats(sats paid + RESCUE_MAX)` would pass 1,000M: first come, first served, and the pool always opens at exactly the pre-hack price. 12 of 27 fit if the largest come first. |
| 3 | `fund-rescue` open to anyone and refundable: a stranger can push the deploy over 1,000M for free | `mxqtd2d0` (Iskander) | Only the 3 white-hat wallets (white-hat.id, white-hat.btc, white-hat-3.btc), at most 2,383,172 sats in total (`RESCUE_MAX`, post-mortem). |
| — | STX payers: Jing router dust blocking release, router-reported `out` trusted, gross `with-stx` limit, refund division by zero, swap timing | `mxqxkzwu`, `mxqtl6tf`, `mxr0tklk`, `mxqtgbit`, `mxrck9c4`, `mxv68k6x` | Gone: re-entry is **sats only**. The 3 STX sellers pay their STX at 386 sats per STX (Kraken 2026-12-16, the B vote's rate; fixed in the quota). No swap, no router, no STX refunds. |

## Open (next, one at a time)

| Issue | First reported |
|---|---|
| `SP1JAG6…` quota 78.86M FAKFUN for 19,559 sats: bought at block 9,710,831 and sold 9 blocks later | `mxr0tklk` |
| `SMAQBT70…` removed its Charisma LP (2,655,142 sats + 62.46M FAKFUN) 62 blocks before the sell its quota is built on | `mxrgx7hn` |
| Single-sided `deposit-sbtc-for-lp` has no price bound (spot quote passed as its own max) | `mxqtgbit` |
| Pool seed under `MIN_SEED` (10,000 sats) blocks the deploy | `mxqtfz6q` |
| To check: ~50k FAKFUN minted to contracts that cannot move it (game-wager-v1, bob-bonus-faktory) | `mxqto0gq`, `mxqtq7qs` |

## Not valid

- `mxs42k8d` (Charisma LP credits use the wrong divisor): the credits match `LP × pool FAKFUN / LP supply` with
  LP supply 20,761,249.
- `mxulwrpe` (`refund-rescue` has no released guard): it checks `released`, and seller and rescue refunds are counted
  separately.
- `mxvndbq2` (single-sided 40% not paid to the depositor): intended, the 40% LP goes to the burn address.

## Winner

Not picked yet.
