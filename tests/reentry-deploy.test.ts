// The token deploy always goes through at the opening price, which leaves room for all 27 sellers. Deploys the four contracts again (under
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
const v7 = { clarityVersion: 7 as const };

const real = fs.readFileSync("contracts/fakfun-reentry-faktory.clar", "utf8");
const HOLDERS = BigInt(real.match(/define-constant HOLDERS u(\d+)/)![1]);
const OPEN_SATS = BigInt(real.match(/define-constant OPEN_SATS u(\d+)/)![1]);
const OPEN_FAKFUN = BigInt(real.match(/define-constant OPEN_FAKFUN u(\d+)/)![1]);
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
  for (const c of ["fakfun-faktory-pool-v3"]) {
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
  return { paying, sats, rest: MAX - HOLDERS - bought, atOpen: (sats * OPEN_FAKFUN) / OPEN_SATS, reentry };
}

describe("token deploy after the re-entry", () => {
  for (const n of [0, 8, 12, 27]) {
    it(`goes through at the opening price when the ${n} largest sellers pay`, () => {
      const r = run(n);
      const pool = fakOf(`${owner}.fakfun-faktory-pool-v3`);
      const left = fakOf(owner);
      // the opening price leaves room for every seller: all who try get in, and the pool opens at exactly that price
      expect(r.paying.length).toBe(n);
      expect(pool).toBe(r.atOpen);
      expect(left).toBe(r.rest - pool); // the rest to the deployer
      expect(sbtcOf(`${owner}.fakfun-faktory-pool-v3`)).toBe(r.sats);
      expect(sbtcOf(r.reentry)).toBe(0n);
      for (const q of r.paying) expect(fakOf(q.who)).toBeGreaterThanOrEqual(q.fakfun);
      const supply = cvToValue(simnet.callReadOnlyFn(`${owner}.fakfun-faktory-v2`, "get-total-supply", [], deployer).result).value;
      expect(BigInt(supply)).toBe(MAX);
    });
  }
});
