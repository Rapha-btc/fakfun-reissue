// Builds contracts/fakfun-reentry-faktory.clar from the template and snapshot/reentry.json.
// Price per seller = exactly what they received: STX if they sold into the Bitflow STX pool (more than
// 1 STX in), otherwise sats (small STX amounts on sBTC sells are fee change, not the price).
// Run: node scripts/gen-reentry.mjs
import fs from "node:fs";
const r = JSON.parse(fs.readFileSync("snapshot/reentry.json"));
const q = r.map((s) => {
  const stx = BigInt(s.stx) > 1_000_000n;
  return { who: s.who, fakfun: s.fakfun, sats: stx ? "0" : s.sbtc, ustx: stx ? s.stx : "0" };
});
for (const x of q) if (x.sats === "0" && x.ustx === "0") throw new Error(`no price for ${x.who}`);
const total = q.reduce((t, x) => t + BigInt(x.fakfun), 0n);
const src = fs.readFileSync("contracts/fakfun-reentry-faktory.template.clar", "utf8")
  .replace("__SELLERS__", String(q.length))
  .replace("__FAKFUN_TOTAL__", total.toString())
  .replace("__QUOTAS__", q.map((x) => `  { who: '${x.who}, fakfun: u${x.fakfun}, sats: u${x.sats}, ustx: u${x.ustx} }`).join("\n"));
fs.writeFileSync("contracts/fakfun-reentry-faktory.clar", src);
// clarinet check copy: same contract, the Jing router swapped for contracts/deps/jing-router-stub.clar and no entry window
fs.writeFileSync("contracts/deps/fakfun-reentry-faktory.check.clar",
  ";; GENERATED for clarinet check only: the real contract is contracts/fakfun-reentry-faktory.clar\n" +
  src.replace("'SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.swap-router-sbtc-stx-jing-v6-1", ".jing-router-stub")
    // simnet deploys the token right after this contract: a 0-block window lets the token's deploy run release-to-pool
    .replace("(define-constant ENTRY_BLOCKS u1440)", "(define-constant ENTRY_BLOCKS u0)")
    // nobody pays in simnet: pretend 100k sats (pool-v3's minimum seed is 10k) and skip the sBTC transfer
    .replace("(+ (var-get sats-paid) (var-get rescue-sats) (var-get swapped-sats))", "(+ u100000 (var-get sats-paid) (var-get rescue-sats) (var-get swapped-sats))")
    .replace("    (and (> sats u0)\n      (try! (as-contract?", "    (and false\n      (try! (as-contract?"));
console.log(`${q.length} quotas, ${q.filter((x) => x.ustx !== "0").length} in STX, ${src.length} bytes`);
