# Audit bounty mxqt7wic: triage and decisions

Bounty: https://aibtc.com/bounties/mxqt7wic65d6d1035745 (11,000 sats, closes 2026-12-23 23:59 UTC), on `a34cc8c`.
56 entries as of 2026-12-20. Most repeat the same deploy bug; the list below keeps each issue once, credited to its
first reporter.

## Fixed

| # | Issue | First reported | Decision / fix |
|---|---|---|---|
| 1 | The holder snapshot was to be retaken right before deploy, after the re-entry, while the drained Charisma pool still trades (725M FAKFUN for ~163k sats): ~50,000 sats buy ~170M old FAKFUN, reissued 1:1 | `mxr0tklk` (SP51PHZA8…) | Snapshot is **final at block 9,739,963** (README, `scripts/snapshot.mjs`, reissue page). FAKFUN bought after it gets nothing. Contracts already used it. |
| 2 | Token deploy fails when enough sellers buy back: holders 278.48M + sellers up to 574.65M + the FAKFUN pairing their sats at the pre-hack price exceed 1,000M (the 9 largest sellers with the rescue are enough) | `mxqtd2d0` (Iskander) | The pool opens slightly above the pre-hack price, 0.040608 sat per FAKFUN instead of 0.039667 (+2.4%), so that all 27 sellers' sats + the full rescue pair with exactly what is left of the 1,000M: every seller can re-enter, the deploy always goes through, nothing is left over if all 27 pay (accepted). `reenter` still refuses (`u412`) anyone who would not fit, as a safety net. Re-entry is sats only (item below). |
| 3 | `fund-rescue` open to anyone and refundable: a stranger can push the deploy over 1,000M for free | `mxqtd2d0` (Iskander) | Only the 3 white-hat wallets (white-hat.id, white-hat.btc, white-hat-3.btc), at most 2,383,172 sats in total (`RESCUE_MAX`, post-mortem). |
| — | STX payers: Jing router dust blocking release, router-reported `out` trusted, gross `with-stx` limit, refund division by zero, swap timing | `mxqxkzwu`, `mxqtl6tf`, `mxr0tklk`, `mxqtgbit`, `mxrck9c4`, `mxv68k6x` | Gone: re-entry is **sats only**. The 3 STX sellers pay their STX at 386 sats per STX (Kraken 2026-12-16, the B vote's rate; fixed in the quota). No swap, no router, no STX refunds. Why: simpler, and one currency for every seller. At 410 sats per STX (2026-12-20) the 3 pay about 6% less than their STX is worth today: accepted. |

| 5 | rafico.btc (`SP1JAG6TV2XRYFGJN7CAAN6Z3CEW2YMZWMHJAJV91`) quota counted a sell of FAKFUN it bought 9 blocks earlier (78.86M bought for 20,000 sats at block 9,710,831, sold for 19,559) | `mxr0tklk` | `scripts/resolve-buys.mjs` lists paid buys by sellers after the drain; `gen-token.mjs` nets each buy against the same wallet's LATER sells only. rafico.btc: 125.29M for 671,150 sats -> 46.43M for 651,150 sats. chavita.btc (`SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22`) keeps 0.60M for 6,881 sats: its sell came before its buys. |
| 6 | The white-hat bots were reissued 1:1 (white-hat.id 4.13M, white-hat.btc 3.56M) though they held 0 before the drain and bought nearly all of it cheaply after | `mxqxkzwu`, `mxr8skra`, `mxr0tklk` | The 3 bots get nothing. The 0.40M of chavita.btc's own pre-drain FAKFUN it sent white-hat.id (block 9,650,742) is reissued to chavita.btc, plus 0.56M: the 22,133 sats (8,006 sats + 36.6 STX at 386) chavita.btc paid for the bots' FAKFUN, at the pre-hack price. Holders 278.48M -> 271.74M. Amounts from the reports' traces (Hiro times out on the bots' history). |

| 7 | Single-sided `deposit-sbtc-for-lp` had no price bound (spot quote passed as its own max) | `mxqtgbit` | Single-sided is out of this relaunch: the token mints the FAKFUN left over to the deployer (chavita.btc), who may seed a single-sided contract later. The kept copy (`contracts/later/`) has a `max-sbtc` limit and never gives FAKFUN cheaper than the opening price. Every other single-sided report (FCFS, forced withdraw, repeatable withdraw-remaining, 60/40 rounding) no longer applies to this relaunch. |

| 8 | FAKFUN minted to contracts that may not move the new token (`SP28MP1HQDJWQAFSQJN2HBAXBVP7H7THD1W2NYZVK.game-wager-v1` 34,207.69, `SP29D6YMDNAKN1P045T6Z817RTE1AC0JAA99WAX2B.bob-bonus-faktory` 15,589, `SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.bob-bonus-faktory` 466) | `mxqto0gq`, `mxqtq7qs` | Minted to each contract's deployer instead (`SP28MP1HQDJWQAFSQJN2HBAXBVP7H7THD1W2NYZVK`, `SP29D6YMDNAKN1P045T6Z817RTE1AC0JAA99WAX2B`, chavita.btc), whether or not the contract could move it (`scripts/gen-token.mjs` TO_DEPLOYER). |

## Open

None.

## Not valid
- `mxqtfz6q` (pool seed under `MIN_SEED`, 10,000 sats, blocks the deploy): accepted risk. The white hats fund their
  2,383,172 sats with `fund-rescue` before the deadline, far above 10,000; we trust them to.
- `mxrgx7hn` (`SMAQBT70FCQQQZ56DJW0YKDY5SXPSN1KD8DJ8WPP` keeps the 2,655,142 sats it took out as LP before selling):
  those sats were its own; the quota prices only the FAKFUN it sold. LPs who left early also left less to drain.

- `mxs42k8d` (Charisma LP credits use the wrong divisor): the credits match `LP × pool FAKFUN / LP supply` with
  LP supply 20,761,249.
- `mxulwrpe` (`refund-rescue` has no released guard): it checks `released`, and seller and rescue refunds are counted
  separately.
- `mxvndbq2` (single-sided 40% not paid to the depositor): intended, the 40% LP goes to the burn address.

## Winner

Iskander (`mxqtd2d0`, https://gist.github.com/Iskander-Agent/e1cb475727b7850a14e809729708465e): first to report
the most serious bug, the token deploy failing for everyone once enough sellers bought back (item 2), and the open
`fund-rescue` (item 3). Accepted 2026-12-20 (submission `mxqtd2d09f4f431e0b4d`); PAID 11,000 sats to `SP3JR7JXFT7ZM9JKSQPBQG1HPT0D365MA5TN0P12E` on 2026-12-20, tx 0de80e6f84dfbb9823398b1e5c0e61db925a691b97e187b7df928a490dcb09bc.
