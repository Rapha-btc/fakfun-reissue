// The token deploy always goes through at the pre-hack price: reenter refuses sellers past the 1,000M. Deploys the four contracts again (under
// another wallet, so the relative names resolve) with the real 10-day window and real sBTC: sellers pay, white hats
// pay in, then the token is deployed.
import { describe, expect, it } from "vitest";
import { Cl, cvToValue } from "@stacks/transactions";
import fs from "node:fs";

const accounts = simnet.getAccounts();
const deployer = accounts.get("deployer")!;
const alice = accounts.get("wallet_1")!;
const owner = accounts.get("wallet_2")!;
const SBTC = "SM3VDXK3WZZSA84XXFKAFAF15NNZX32CTSG82JFQ4.sbtc-token";
const ID = "SP22A5S8P4F56H6ND2XZDSYTJ3VWXP8BERX2CGG2E";
const RESCUE = 2383172n;
const MAX = 100000000000000000n;
const REF_SATS = 13636298n;
const REF_FAKFUN = 34377316548982242n;
const v7 = { clarityVersion: 7 as const };

const real = fs.readFileSync("contracts/fakfun-reentry-faktory.clar", "utf8");
const HOLDERS = BigInt(real.match(/define-constant HOLDERS u(\d+)/)![1]);
const quotas = [...real.matchAll(/who: '(\S+), fakfun: u(\d+), sats: u(\d+)/g)]
  .map((m) => ({ who: m[1], fakfun: BigInt(m[2]), sats: BigInt(m[3]) }));

function sendSbtc(amount: bigint, to: string) {
  expect(simnet.callPublicFn(SBTC, "transfer", [Cl.uint(amount), Cl.principal(alice), Cl.principal(to), Cl.none()], alice).result)
    .toBeOk(Cl.bool(true));
}
function sbtcOf(who: string) {
  return BigInt(cvToValue(simnet.callReadOnlyFn(SBTC, "get-balance", [Cl.principal(who)], deployer).result).value);
}
function fakOf(who: string) {
  return BigInt(cvToValue(simnet.callReadOnlyFn(`${owner}.fakfun-faktory-v2`, "get-balance", [Cl.principal(who)], deployer).result).value);
}

// the first `n` sellers of the list (largest first) pay, then the token is deployed
function run(n: number) {
  const reentry = `${owner}.fakfun-reentry-faktory`;
  simnet.deployContract("fakfun-reentry-faktory", real, v7, owner);
  for (const c of ["fakfun-faktory-pool-v3", "fakfun-single-faktory"]) {
    simnet.deployContract(c, fs.readFileSync(`contracts/${c}.clar`, "utf8"), v7, owner);
  }

  // the first n sellers try; reenter refuses (u412) whoever no longer fits under the 1,000M
  const paying = [];
  for (const q of quotas.slice(0, n)) {
    sendSbtc(q.sats, q.who);
    const res = simnet.callPublicFn(reentry, "reenter", [], q.who).result;
    if (res.type === "ok") paying.push(q);
    else expect(res).toBeErr(Cl.uint(412));
  }
  sendSbtc(RESCUE, ID);
  expect(simnet.callPublicFn(reentry, "fund-rescue", [Cl.uint(RESCUE)], ID).result).toBeOk(Cl.uint(RESCUE));
  simnet.mineEmptyBurnBlocks(1440);

  simnet.deployContract("fakfun-faktory-v2", fs.readFileSync("contracts/fakfun-faktory-v2.clar", "utf8"), v7, owner);

  const sats = paying.reduce((s, q) => s + q.sats, 0n) + RESCUE;
  const bought = paying.reduce((s, q) => s + q.fakfun, 0n);
  return { paying, sats, rest: MAX - HOLDERS - bought, atPreHack: (sats * REF_FAKFUN) / REF_SATS, reentry };
}

describe("token deploy after the re-entry", () => {
  // sellers who get in, in list order (largest first; the 17th, SP3X75QCH10WGBECRBZR61NSKXV0VGZKPM29HH4NX, is the first refused)
  const PAID: Record<number, number> = { 0: 0, 8: 8, 12: 12, 27: 22 };
  for (const n of [0, 8, 12, 27]) {
    it(`goes through at the pre-hack price when the ${n} largest sellers try to pay`, () => {
      const r = run(n);
      const pool = fakOf(`${owner}.fakfun-faktory-pool-v3`);
      const single = fakOf(`${owner}.fakfun-single-faktory`);
      // reenter keeps everything under the 1,000M: the pool always opens at exactly the pre-hack price
      expect(r.paying.length).toBe(PAID[n]);
      expect(pool).toBe(r.atPreHack);
      expect(single).toBe(r.rest - pool);
      expect(single).toBeGreaterThan(0n);
      expect(sbtcOf(`${owner}.fakfun-faktory-pool-v3`)).toBe(r.sats);
      expect(sbtcOf(r.reentry)).toBe(0n);
      const info = cvToValue(simnet.callReadOnlyFn(`${owner}.fakfun-single-faktory`, "get-pool-info", [], deployer).result);
      expect(info.started.value).toBe(true);
      for (const q of r.paying) expect(fakOf(q.who)).toBeGreaterThanOrEqual(q.fakfun);
      const supply = cvToValue(simnet.callReadOnlyFn(`${owner}.fakfun-faktory-v2`, "get-total-supply", [], deployer).result).value;
      expect(BigInt(supply)).toBe(MAX);
    });
  }
});
