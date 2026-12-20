// Only the 3 white-hat wallets may call fund-rescue. The clarinet check copy closes re-entry at once
// (ENTRY_BLOCKS u0), so this deploys it again with the real 10-day window.
import { describe, expect, it } from "vitest";
import { Cl } from "@stacks/transactions";
import fs from "node:fs";

const accounts = simnet.getAccounts();
const deployer = accounts.get("deployer")!;
const alice = accounts.get("wallet_1")!;
const SBTC = "SM3VDXK3WZZSA84XXFKAFAF15NNZX32CTSG82JFQ4.sbtc-token";
const WHITE_HATS = [
  "SP22A5S8P4F56H6ND2XZDSYTJ3VWXP8BERX2CGG2E",
  "SP22PWGQRHTTYS3V22EP2FZ98NNN4R5JTK0NW82F2",
  "SP2SD2W4AQF4G6AA8HH0WV5HAHRP2KY2P0ZZDDGWC",
];

describe("fund-rescue", () => {
  it("takes sats from the 3 white hats, up to RESCUE_MAX, and refuses anyone else", () => {
    // arrange
    const src = fs.readFileSync("contracts/deps/fakfun-reentry-faktory.check.clar", "utf8")
      .replace("(define-constant ENTRY_BLOCKS u0)", "(define-constant ENTRY_BLOCKS u1440)");
    expect(src).toContain("ENTRY_BLOCKS u1440");
    simnet.deployContract("reentry-open", src, { clarityVersion: 7 }, deployer);
    const reentry = `${deployer}.reentry-open`;
    for (const who of WHITE_HATS) {
      const sent = simnet.callPublicFn(SBTC, "transfer", [Cl.uint(1000), Cl.principal(alice), Cl.principal(who), Cl.none()], alice);
      expect(sent.result).toBeOk(Cl.bool(true));
    }

    // act + assert
    expect(simnet.callPublicFn(reentry, "fund-rescue", [Cl.uint(1000)], alice).result).toBeErr(Cl.uint(401));
    expect(simnet.callPublicFn(reentry, "fund-rescue", [Cl.uint(1000)], deployer).result).toBeErr(Cl.uint(401));
    for (const who of WHITE_HATS) {
      expect(simnet.callPublicFn(reentry, "fund-rescue", [Cl.uint(1000)], who).result).toBeOk(Cl.uint(1000));
    }
    // 3,000 in: at most 2,380,172 more (RESCUE_MAX 2,383,172)
    const id = WHITE_HATS[0];
    simnet.callPublicFn(SBTC, "transfer", [Cl.uint(3000000), Cl.principal(alice), Cl.principal(id), Cl.none()], alice);
    expect(simnet.callPublicFn(reentry, "fund-rescue", [Cl.uint(2380173)], id).result).toBeErr(Cl.uint(411));
    expect(simnet.callPublicFn(reentry, "fund-rescue", [Cl.uint(2380172)], id).result).toBeOk(Cl.uint(2380172));
  });
});
