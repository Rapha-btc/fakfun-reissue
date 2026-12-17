// End-to-end in simnet: the token's deploy has opened fakfun-faktory-pool-v3 and fakfun-single-faktory
// (clarinet check copy of the re-entry contract: pretends 100k pool sats, so the test first sends the pool those
// sats to make its reserves real). Then a user brings sBTC single-sided, waits out the lock, and withdraws
// 60% of their LP while 40% goes to the burn address; the depositor takes back the FAKFUN nobody matched.
import { describe, expect, it } from "vitest";
import { Cl, cvToValue } from "@stacks/transactions";

const accounts = simnet.getAccounts();
const deployer = accounts.get("deployer")!;
const alice = accounts.get("wallet_1")!;
const SBTC = "SM3VDXK3WZZSA84XXFKAFAF15NNZX32CTSG82JFQ4.sbtc-token";
const BURN = "SP000000000000000000002Q6VF78";
const pool = `${deployer}.fakfun-faktory-pool-v3`;
const single = `${deployer}.fakfun-single-faktory`;
const token = Cl.contractPrincipal(deployer, "fakfun-faktory-v2");

function sbtc(who: string) {
  return BigInt(cvToValue(simnet.callReadOnlyFn(SBTC, "get-balance", [Cl.principal(who)], deployer).result).value);
}
function fak(who: string) {
  return BigInt(cvToValue(simnet.callReadOnlyFn(`${deployer}.fakfun-faktory-v2`, "get-balance", [Cl.principal(who)], deployer).result).value);
}
function lp(who: string) {
  return BigInt(cvToValue(simnet.callReadOnlyFn(pool, "get-balance", [Cl.principal(who)], deployer).result).value);
}
function reserves() {
  const r = cvToValue(simnet.callReadOnlyFn(pool, "get-reserves-quote", [], deployer).result);
  return { sbtc: BigInt(r.sbtc.value), token: BigInt(r.token.value), lp: BigInt(r["lp-supply"].value) };
}

describe("fakfun-single-faktory on the reissue pool", () => {
  it("deposit sBTC, lock, withdraw 60% to the user and 40% of the LP to the burn address", () => {
    // arrange: the pool was opened by the token's deploy with 100k pretend sats; make them real
    const r0 = reserves();
    expect(r0.sbtc).toBe(100000n);
    expect(r0.lp).toBe(100000n);
    expect(lp(BURN)).toBe(100000n);
    const fund = simnet.callPublicFn(SBTC, "transfer", [Cl.uint(100000), Cl.principal(alice), Cl.principal(pool), Cl.none()], alice);
    expect(fund.result).toBeOk(Cl.bool(true));
    const singleFak0 = fak(single);
    expect(singleFak0).toBeGreaterThan(0n);

    // act: alice adds 10,000 LP worth (10% of the pool) single-sided
    const aliceSbtc0 = sbtc(alice);
    const dep = simnet.callPublicFn(single, "deposit-sbtc-for-lp", [token, Cl.uint(10000)], alice);
    expect(dep.result).toBeOk(Cl.uint(10000));
    const r1 = reserves();
    expect(r1.sbtc).toBe(110000n);
    expect(sbtc(alice)).toBe(aliceSbtc0 - 10000n);
    const tokenUsed = singleFak0 - fak(single);
    expect(r1.token - r0.token).toBe(tokenUsed);

    // locked before LOCK_PERIOD
    const early = simnet.callPublicFn(single, "withdraw-lp-tokens", [token], alice);
    expect(early.result).toBeErr(Cl.uint(407));

    simnet.mineEmptyBurnBlocks(12960);
    const out = simnet.callPublicFn(single, "withdraw-lp-tokens", [token], alice);
    expect(out.result).toBeOk(Cl.uint(6000));

    // assert: 6,000 LP removed and paid to alice, 4,000 LP now held by the burn address
    expect(lp(BURN)).toBe(104000n);
    expect(lp(single)).toBe(0n);
    expect(sbtc(alice)).toBe(aliceSbtc0 - 10000n + 6000n);
    expect(fak(alice)).toBe((tokenUsed * 6000n) / 10000n);
    const r2 = reserves();
    expect(r2.sbtc).toBe(104000n);
    expect(r2.lp).toBe(104000n);

    // the depositor (the token's deployer) takes back the FAKFUN nobody matched
    const dep0 = fak(deployer);
    const rest = simnet.callPublicFn(single, "withdraw-remaining-token", [token], deployer);
    expect(rest.result).toBeOk(Cl.uint(singleFak0 - tokenUsed));
    expect(fak(deployer)).toBe(dep0 + singleFak0 - tokenUsed);
    expect(fak(single)).toBe(0n);
  });
});
