# fakfun-reissue

Data and scripts for reissuing FAKFUN after the `sbtc-fakfun-amm-lp-v1` drain (first drain loop: block 9,642,398,
2026-12-03 12:40:46 UTC). Post-mortem: https://fak.fun/post-mortem

The plan (new FAKFUN: same name, symbol, decimals and 1,000M supply, all minted at deploy, in this order):
1. **Re-entry first** (`fakfun-reentry-faktory`, deployed before the token): for **10 days**, everyone who sold
   after the drain started (27 sellers, same deal for all, Rapha's wallets included) may buy back, once, exactly the
   FAKFUN they sold for exactly what they received, in sats (the 3 sells into the Bitflow STX pool: their STX at 386
   sats per STX, Kraken 2026-12-16, fixed in the quota). The white hats (3 fixed wallets, nobody else can call
   `fund-rescue`, at most 2,383,172 sats) pay in every sat they recovered; they pay their own gas. The contract only
   holds sats; nothing is minted yet. If the rest never happens, everyone is
   refunded in sats.
2. **Token deploy** (1,000M), three mints: **holders** 1:1 (hackers and pools excluded, LP holders and presale seat
   owners credited, white-hat bots excluded; 256 holders, 271.74M), **re-entry**: each seller who paid gets the FAKFUN they sold
   (only known after the deadline), and **the rest** to the owner.
3. **Pool v3**: the owner takes every sat from the re-entry contract (`release-to-pool`) and seeds the faktory-pool-v3
   FAKFUN pool with them and the FAKFUN that pairs with them at the **pre-hack price** (below); the LP goes to the
   burn address.
4. **The rest**: any FAKFUN left after the pool (0 if all 27 sellers re-enter) is minted to the deployer
   (chavita.btc), who may seed a single-sided contract with it later. Single-sided is not part of this relaunch
   (`contracts/later/`, kept for reference).

## The accounting (how to check it)

Everything below is reproducible from chain data with the scripts in this repo. Units: FAKFUN has 8 decimals,
so 1 FAKFUN = 100,000,000 units and the supply is 1,000M FAKFUN = 100,000,000,000,000,000 units.
The snapshot is **final**: Stacks block **9,739,963** (`snapshot/fakfun-holders.json` meta). It is not retaken before
deploy. Old FAKFUN bought or received after that block gets nothing; whoever held it at that block gets the new FAKFUN,
even if they moved or sold it since.

### Decisions (who gets what, and why)

| Address | Old FAKFUN | Decision | Why |
|---|---|---|---|
| Every other holder (wallets, `SP2ZNGJ…` Charisma's deployer wallet included) | their balance | reissued 1:1 | same rule for everyone |
| White-hat bots white-hat.id, white-hat.btc, white-hat-3.btc | 7.70M | nothing; 0.40M + 0.56M to chavita.btc | they held 0 before the drain and bought cheaply after it; the 0.40M was chavita.btc's own pre-drain FAKFUN, and the 0.56M is the 22,133 sats it paid for the bots' FAKFUN, at the pre-hack price (`scripts/gen-token.mjs`) |
| 11 hackers (`HACKERS` in `scripts/snapshot.mjs`, as in the post-mortem); 2 still hold dust | 2,202 units | nothing, not even dust | they drained the pool |
| Charisma pool `SP2ZNGJ…sbtc-fakfun-amm-lp-v1` (drained) | 725.92M | not minted to the pool; its LP holders are credited their share | we no longer mint to Charisma contracts: the old pool only trades the old token, so tokens minted to it would be stuck |
| ↳ its LP sent to the burn address `SP000000000000000000002Q6VF78` (99.3% of the LP) | 720.63M | credited to nobody | burnt LP belongs to nobody; this is the room that funds the re-entry reserve and the pool seed |
| Charisma launchpad B/FAKFUN pool `SP22KATK…b-fakfun-v1` (2025-07, not a hacker) | 8,839.7 | not minted to the pool; 100% of its LP is held by `SP22KATK…`, who is credited | same rule as the other pools |
| Bitflow pool `SM1793…xyk-pool-fakfun-stx-v-1-1` | 19.44M | not minted to the pool; every LP holder credited | same rule; its locked minimum LP (1,000 LP held by the pool itself) goes to Bitflow's `SM1793` multisig |
| Bitflow aggregator treasury `SP3B8F1…agg-treasury-v-1-1` | 42.7 | reissued 1:1 | Bitflow fee wallet; its admin can sweep any token out, so nothing is stuck |
| XLink / ALEX bridge `SP673Z4…meta-peg-out-endpoint-v2-04` | 0.886M | nothing | tokens in transit in a bridge, not a holder |
| Presale `SPV9K21…fakfun-pre-faktory` | 12M | not minted to the contract; each seat owner gets its unclaimed FAKFUN | the presale only pays the old token (hardcoded), and vesting ended long ago: 3 owners each have 4M left (`scripts/pre-seats.mjs`, `snapshot/pre-seats.json`) |

### 1. Holders: who gets the new FAKFUN 1:1

| Step | Addresses | FAKFUN units |
|---|---|---|
| Holding old FAKFUN (Hiro `/extended/v1/tokens/ft/{asset}/holders`, non-zero only) | 262 | 100,000,000,000,000,000 |
| − Charisma pool `SP2ZNGJ85ENDY6QRHQ5P2D4FXKGZWCKTB2T0Z55KS.sbtc-fakfun-amm-lp-v1` | −1 | −72,591,593,145,991,939 |
| − Bitflow pool `SM1793C4R5PZ4NS4VQ4WMP7SKKYVH8JZEWSZ9HCCR.xyk-pool-fakfun-stx-v-1-1` | −1 | −1,943,743,055,661,837 |
| − presale `SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.fakfun-pre-faktory` | −1 | −1,200,000,000,000,000 |
| − XLink / ALEX bridge `SP673Z4BPB4R73359K9HE55F2X91V5BJTN5SXZ5T.meta-peg-out-endpoint-v2-04` | −1 | −88,589,174,564,436 |
| − B/FAKFUN pool `SP22KATK6MJF40987KB2KSZQ6E027HQ0CPP73C9Y.b-fakfun-v1` | −1 | −883,971,962,010 |
| − hacker `SP1RZBPS3ACD89EJRQECDFZBG1TK092XY0QX8EJK` | −1 | −1,608 |
| − hacker `SPTW93WAB5AGTJRDDNGHXPWQAW1YT8XAD5SXZE6Q` | −1 | −594 |
| **Wallets reissued 1:1** | **255** | **24,175,190,651,817,576** |
| + LP credits (§2) | +2 new lines | +2,472,831,963,742,357 |
| + presale unclaimed seats (§2) | +0 new lines | +1,200,000,000,000,000 |
| **New FAKFUN to holders** | **257** | **27,848,022,615,559,933** (278.48M) |

Hackers get nothing: none of the 11 hacker addresses appears in the generated token or in the re-entry list.

### 2. Credits instead of contracts

LP credit = `LP held × pool's FAKFUN ÷ LP supply` (integer division), read at the same block
(`snapshot/lp-credits.json`).

| Pool | LP holder | LP | LP supply | FAKFUN units | Credited |
|---|---|---|---|---|---|
| Charisma | `SP000000000000000000002Q6VF78` (burnt LP) | 20,610,182 | 20,761,249 | 72,063,388,209,873,424 | no |
| Charisma | `SP3Q7W8W5FGFJGGWEKVW4PQ8MYTR3EMYQRJFN2RRC` | 100,000 | 20,761,249 | 349,649,450,984,340 | yes |
| Charisma | `SP3W8BCK1KKJB8H34QA2RWV2Z35E7RNPKEXJSFAF0` | 44,622 | 20,761,249 | 156,020,578,018,232 | yes |
| Charisma | `SP2ZNGJ85ENDY6QRHQ5P2D4FXKGZWCKTB2T0Z55KS` (Charisma's deployer wallet) | 6,445 | 20,761,249 | 22,534,907,115,940 | yes |
| Bitflow | `SP13HMWTDX1WCKXSD7V8TPTX165TXAAM01G9RSQJ3` | 72,435,738,816 | 142,085,487,678 | 990,927,832,294,972 | yes |
| Bitflow | `SM1793C4R5PZ4NS4VQ4WMP7SKKYVH8JZEWSZ9HCCR` (Bitflow multisig) | 69,649,747,862 | 142,085,487,678 | 952,815,209,686,768 | yes |
| Bitflow | the pool's own locked minimum LP | 1,000 | 142,085,487,678 | 13,680,095 | yes, to `SM1793…` |
| B/FAKFUN | `SP22KATK6MJF40987KB2KSZQ6E027HQ0CPP73C9Y` | 280,000,000,000 | 280,000,000,000 | 883,971,962,010 | yes |

Presale credit = `seats × 10M FAKFUN − claimed`, read from `fakfun-pre-faktory` (`get-contract-status`,
`get-user-info`); `scripts/snapshot.mjs` stops if the unclaimed total differs from the contract's balance.

| Seat owner | Seats | Claimed | Credited |
|---|---|---|---|
| `SP1TA5M9PCE2C2YJMF0KW02X6RB22B829375P46F8` | 1 | 6M | 400,000,000,000,000 (4M) |
| `SPP90JN2DSY4PHMKG613G3163A5VEQSN2KB2FAHP` | 1 | 6M | 400,000,000,000,000 (4M) |
| `SP2RNHHQDTHGHPEVX83291K4AQZVGWEJ7WCQQDA9R` | 1 | 6M | 400,000,000,000,000 (4M) |

The other 7 seat owners have claimed everything. A credit is added to the holder's own line; only `SM1793…` and
`SP3Q7W8…` hold no old FAKFUN in the wallet, so they are the only 2 new lines (255 + 2 = 257). Rounding down
leaves a few units of each pool uncredited.

### 3. Re-entry: sellers after the drain

Rule: everyone who sold FAKFUN after the drain started (first drain loop at Stacks block 9,642,398,
2026-12-03 12:40:46 UTC) may, for **10 days**, buy back exactly the FAKFUN they sold for exactly what they
received. Same deal for everyone, Faktory's and Rapha's own wallets included. Hackers and the white-hat bots
are not on the list (the bots bought and sold for zero net).

How the list is built:
1. `snapshot/db-sells.json`: every FAKFUN sell after block 9,642,398 in the fak.fun backend trade index
   (59 txs). That index records the contract caller, so a sell through a router shows the router, not the user.
2. `scripts/resolve-sells.mjs` reads each tx from chain: the seller is the tx `sender_address`; amounts are
   the seller's own net FAKFUN out and net sBTC / STX in, from the tx's asset events (`snapshot/sells-resolved.json`).
3. `scripts/gen-token.mjs` sums them per seller (`snapshot/reentry.json`); `scripts/gen-reentry.mjs` writes them
   as the quotas of `contracts/fakfun-reentry-faktory.clar`. Everyone buys back in sats: a seller paid in STX (sells
   routed to the Bitflow STX pool) pays their STX at 386 sats per STX, so no STX swap is needed.

Result: **27 sellers, up to 57,464,814,856,315,253 units (574.65M)**. Nothing is reserved: the token mints a
seller's FAKFUN at deploy only if `fakfun-reentry-faktory` marks them paid.
Known gap: the backend index can miss blocks, so the list still needs a full cross-check against chain events.

### 4. The 1,000M split

`contracts/fakfun-faktory-v2.clar` is deployed after the re-entry closes, by the wallet that
owns `fakfun-reentry-faktory` and deploys `fakfun-faktory-pool-v3`. In that one deploy it:

| Step | FAKFUN units | Known |
|---|---|---|
| mints **toHolders** (§1 + §2, white-hat bots excluded), then asserts the supply equals this total | 27,174,197,787,348,404 (271.74M) | now (final, block 9,739,963) |
| reads `get-quota` for each of the 27 sellers and mints **toReentry** to those marked paid; asserts it equals the re-entry contract's `fakfun-bought` | 0 to 574.65M | after the deadline |
| calls `release-to-pool`: every sat in the re-entry contract goes straight to the pool; **toPoolv3** = `fakfun-for-sats(poolSats)`, never more than what is left | pre-hack price | after the swap |
| mints **the rest** to the deployer, asserts supply = 1,000M | 1,000M − the above | at deploy |

The deployer then seeds faktory-pool-v3 with `poolSats` and `toPoolv3` FAKFUN (its LP goes to the burn address)
and mints `toDeployer` (the rest minus `toPoolv3`) to the deployer. All these numbers are in the
deploy `print`. The token has no mint function: nothing else can ever be minted. What is not reissued (the
Charisma pool's FAKFUN owned by its burnt LP, the bridge's 0.886M and the hackers' dust) and what nobody buys back
ends up in the pool or with the deployer.

**Opening price: every seller fits.** Each seller who pays back takes their FAKFUN and, through their sats, the FAKFUN
those sats pair with in the pool. At the pre-hack price all 27 plus the white hats' 2,383,172 sats would need about 6M
more FAKFUN than the 1,000M holds, so the pool opens slightly higher: **0.040608 sat per FAKFUN instead of 0.039667
(+2.4%)**, the price at which all 27 sellers' sats + the full rescue (9,440,168 sats) pair with exactly what is left
(232.47M). `scripts/gen-reentry.mjs` sets it (`OPEN_SATS : OPEN_FAKFUN`); every seller can re-enter, and if all do,
nothing is left over for the deployer (accepted). `reenter` still refuses (`u412`) a
seller who would not fit, as a safety net.

### 5. Pool seed (sBTC side)

The new faktory-pool-v3 FAKFUN pool is seeded with the deployer's FAKFUN (§4) and the sBTC the white hats recovered
from the drained Charisma pool: **every sat**. The white hats paid the STX gas out of their own pocket, none of it
taken from the pool or from holders (same rule as the B vote). The token's deploy
`print` records these numbers (`poolSeed`); the pool itself is funded by a separate tx after deploy.

| White-hat wallet (FAKFUN pool) | Loops | sBTC recovered | Gas |
|---|---|---|---|
| `SP22A5S8P4F56H6ND2XZDSYTJ3VWXP8BERX2CGG2E` (white-hat.id) | 2,776 | 1,483,328 sats | 1,214.1 STX |
| `SP22PWGQRHTTYS3V22EP2FZ98NNN4R5JTK0NW82F2` (white-hat.btc) | 1,559 | 899,588 sats | 390.0 STX |
| **Total** | **4,335** | **2,382,916 sats** | **1,604.1 STX** |

All **2,382,916 sats** go into the pool; the 1,604.1 STX of gas (619,182 sats at 386 sats per STX) is the white
hats' cost. Both wallets also looped the B pool: the split is measured, not estimated. Each wallet's sBTC was read
on chain at the edges of its B-only loop stretches, and every other gain is FAKFUN (B vote bounty triage,
github.com/Rapha-btc/b-blocks-vote, README-audit-bounty-mxqjnwp5.md, finding 1). It was 2,206,695 before that check.

### Pre-hack price (the price the new pool starts at)

At Stacks block **9,642,397**, the last block before the first drain loop, the Charisma pool
`SP2ZNGJ85ENDY6QRHQ5P2D4FXKGZWCKTB2T0Z55KS.sbtc-fakfun-amm-lp-v1` held (its own `get-reserves-quote`):

| Reserve | Units |
|---|---|
| sBTC (`dx`) | 13,636,298 sats |
| FAKFUN (`dy`) | 34,377,316,548,982,242 (343,773,165.49 FAKFUN) |
| LP supply (`dk`) | 26,523,219 |

So FAKFUN traded at **13,636,298 / 343,773,165.49 = 0.0397 sat per FAKFUN** (about 25.2 FAKFUN per sat).
Check it (read-only call at that block's index hash):

```sh
curl -s -X POST "https://api.hiro.so/v2/contracts/call-read/SP2ZNGJ85ENDY6QRHQ5P2D4FXKGZWCKTB2T0Z55KS/sbtc-fakfun-amm-lp-v1/get-reserves-quote?tip=1e5a4846b8f544b202146e2006b56664718e811d468adcacc21a849a0d4b0dc6" \
  -H 'content-type: application/json' -d '{"sender":"SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22","arguments":[]}'
# -> (ok {dk: u26523219, dx: u13636298, dy: u34377316548982242})
```

The faktory-pool-v3 FAKFUN pool is created at exactly this ratio: for every sat put in,
`sats × 34,377,316,548,982,242 / 13,636,298` FAKFUN units go in with it, so the new pool opens at the
pre-hack price. Its LP is sent to the burn address `SP000000000000000000002Q6VF78`, so that liquidity
stays in the pool for good.

### How to verify

```sh
npm i
npx vitest run                     # simnet: re-entry, fund-rescue, token deploy opens the pool at the opening price
node scripts/pre-seats.mjs         # unclaimed presale seats
node scripts/snapshot.mjs          # holders + LP and presale credits at the current tip (to check only: do not commit, the snapshot is final)
node scripts/resolve-sells.mjs     # sellers after the drain, from chain
node scripts/gen-token.mjs         # contracts/fakfun-faktory-v2.clar + snapshot/reentry.json
node scripts/export-accounts.mjs   # snapshot/accounts.json
curl -s https://fak.fun/fakfun-reissue/accounts.json | cmp - snapshot/accounts.json   # page shows the same data
clarinet check
```

The snapshot is final at block 9,739,963. A rerun reads the current tip, so its balances differ slightly (the old token
still trades); use it to check the rules, not to replace the numbers.
Things worth checking: a hacker or pool that slipped through, an LP holder missed or miscredited, a sell missing
from `db-sells.json` (compare with the chain events of the old token after block 9,642,398), a wrong seller or
amount in `sells-resolved.json`, and that the generated token mints exactly these lines.

The page: https://fak.fun/m/fakfun-reissue. Post-mortem: https://fak.fun/post-mortem

## Files

| Path | What |
|---|---|
| `scripts/snapshot.mjs` | Holders at the tip when run (Hiro holders API) + LP and presale credits; the committed output is final (block 9,739,963) |
| `scripts/pre-seats.mjs` | Unclaimed presale seats in `fakfun-pre-faktory` (run before `snapshot.mjs`) |
| `scripts/snapshot-predrain.mjs` | Holders at block 9,642,397 (`/balances?until_block=`) + LP credits |
| `scripts/resolve-sells.mjs` | Every sell after the drain started, resolved to the real seller (tx sender, not the router) with its net FAKFUN out and sats / STX in |
| `scripts/gen-token.mjs` | Generates `contracts/fakfun-faktory-v2.clar` from the template + `snapshot/reentry.json` |
| `scripts/gen-reentry.mjs` | Generates `contracts/fakfun-reentry-faktory.clar` (quotas) and its clarinet-check copy |
| `contracts/fakfun-faktory-pool-v3.clar` | The FAKFUN instance of faktory-pool-v3 (same code as the audited template) |
| `contracts/deps/` | clarinet check only: the re-entry copy with no entry window, so the token deploys in simnet |
| `scripts/export-accounts.mjs` | Bundles the outputs into `snapshot/accounts.json`, the file the page serves |
| `snapshot/` | Outputs |

The sell list starts from the fak.fun backend trade index (`snapshot/db-sells.json`), which can miss blocks:
it still needs a full cross-check against chain events.

## Single-sided (later, not in this relaunch)

`contracts/later/fakfun-single-faktory.clar` is `rock-single-faktory` (`contracts/reference/rock-single-faktory.clar`,
mainnet `SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.rock-single-faktory`) ported to faktory-pool-v3, with a caller
price limit (`max-sbtc`) and no FAKFUN cheaper than the opening price. It is not deployed with the token: if worth it,
chavita.btc seeds one later with the FAKFUN left over.
