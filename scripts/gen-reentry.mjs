// Builds contracts/fakfun-reentry-faktory.clar from the template and snapshot/reentry.json.
// Price per seller = exactly what they received, in sats: sells into the Bitflow STX pool (more than 1 STX in) at
// SATS_PER_STX (Kraken 2026-12-16, the B vote's rate); small STX amounts on sBTC sells are fee change, not the price.
// Run: node scripts/gen-reentry.mjs
import fs from "node:fs";
const r = JSON.parse(fs.readFileSync("snapshot/reentry.json"));
const SATS_PER_STX = 386n;
const q = r.map((s) => {
  const stx = BigInt(s.stx) > 1_000_000n;
  if (stx && BigInt(s.sbtc) > 0n) throw new Error(`sold for both sats and STX: ${s.who}`);
  return { who: s.who, fakfun: s.fakfun, sats: stx ? ((BigInt(s.stx) * SATS_PER_STX) / 1_000_000n).toString() : s.sbtc, ustx: stx ? s.stx : "0" };
});
for (const x of q) if (x.sats === "0") throw new Error(`no price for ${x.who}`);
const total = q.reduce((t, x) => t + BigInt(x.fakfun), 0n);
// opening price: all sellers' sats + the full rescue pair with exactly what is left of the 1,000M after the holders
// and all sellers; the pre-hack price if that leaves room (never cheaper FAKFUN than before the drain)
const tmpl = fs.readFileSync("contracts/fakfun-reentry-faktory.template.clar", "utf8");
const holdersTotal = BigInt(fs.readFileSync("contracts/fakfun-faktory-v2.clar", "utf8").match(/\(is-eq \(ft-get-supply FAKFUN\) u(\d+)\) \(err u500\)/)[1]);
const RESCUE_MAX = BigInt(tmpl.match(/define-constant RESCUE_MAX u(\d+)/)[1]);
const REF_SATS = 13636298n, REF_FAKFUN = 34377316548982242n;
const allSats = q.reduce((t, x) => t + BigInt(x.sats), 0n) + RESCUE_MAX;
const room = 10n ** 17n - holdersTotal - total;
const [openSats, openFakfun] = room * REF_SATS < allSats * REF_FAKFUN ? [allSats, room] : [REF_SATS, REF_FAKFUN];
const src = tmpl
  .replace("__OPEN_SATS__", openSats.toString())
  .replace("__OPEN_FAKFUN__", openFakfun.toString())
  .replace("__SELLERS__", String(q.length))
  // toHolders as the generated token mints it (run gen-token.mjs first)
  .replace("__HOLDERS_TOTAL__", holdersTotal.toString())
  .replace("__FAKFUN_TOTAL__", total.toString())
  .replace("__QUOTAS__", q.map((x) => `  { who: '${x.who}, fakfun: u${x.fakfun}, sats: u${x.sats} }${x.ustx !== "0" ? ` ;; ${x.ustx} uSTX at ${SATS_PER_STX}` : ""}`).join("\n"));
fs.writeFileSync("contracts/fakfun-reentry-faktory.clar", src);
// clarinet check copy: same contract, no entry window
fs.writeFileSync("contracts/deps/fakfun-reentry-faktory.check.clar",
  ";; GENERATED for clarinet check only: the real contract is contracts/fakfun-reentry-faktory.clar\n" +
  src
    // simnet deploys the token right after this contract: a 0-block window lets the token's deploy run release-to-pool
    .replace("(define-constant ENTRY_BLOCKS u1440)", "(define-constant ENTRY_BLOCKS u0)")
    // nobody pays in simnet: pretend 100k sats (pool-v3's minimum seed is 10k) and skip the sBTC transfer
    .replace("(+ (var-get sats-paid) (var-get rescue-sats))", "(+ u100000 (var-get sats-paid) (var-get rescue-sats))")
    .replace("    (and (> sats u0)\n      (try! (as-contract?", "    (and false\n      (try! (as-contract?"));
console.log(`opening price ${(Number(openSats) / (Number(openFakfun) / 1e8)).toFixed(6)} sat/FAKFUN (pre-hack ${(Number(REF_SATS) / (Number(REF_FAKFUN) / 1e8)).toFixed(6)}): ${openSats} sats : ${openFakfun} units`);
console.log(`${q.length} quotas, ${q.filter((x) => x.ustx !== "0").length} from STX at ${SATS_PER_STX} sats, ${src.length} bytes`);
