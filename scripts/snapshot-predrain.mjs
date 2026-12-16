// FAKFUN holders BEFORE the drain (block 9,642,397, the block before the first drain loop 9,642,398).
// Hiro has no holders-at-block endpoint, so: list every address that ever held FAKFUN (zero balances
// included), read each balance with /balances?until_block=, and check the total equals the supply.
// LP holders of both pools are read the same way and credited their share of the pool's FAKFUN.
// Run: node scripts/snapshot-predrain.mjs -> snapshot/predrain-*.json
import fs from "node:fs";

const API = process.env.STACKS_API || "https://api.hiro.so";
const BLOCK = 9642397;
const FAK = "SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.fakfun-faktory::FAKFUN";
const CHARISMA = "SP2ZNGJ85ENDY6QRHQ5P2D4FXKGZWCKTB2T0Z55KS.sbtc-fakfun-amm-lp-v1";
const BITFLOW = "SM1793C4R5PZ4NS4VQ4WMP7SKKYVH8JZEWSZ9HCCR.xyk-pool-fakfun-stx-v-1-1";
const LPS = { [CHARISMA]: `${CHARISMA}::sBTC-FAKFUN-LP`, [BITFLOW]: `${BITFLOW}::pool-token` };
const BURN = "SP000000000000000000002Q6VF78";
const HACKERS = ["SP100P8RJVYPQNKA5D67VDC7WV5CFE11Z19Q1ZA8T","SP3T69E8BSP2XNQ6WKBGGY06CC382FFNBF6591VA6","SP1PHQEEWGEEH2WA1Y21TP481597WKHC7JNDS6XHC","SPTW93WAB5AGTJRDDNGHXPWQAW1YT8XAD5SXZE6Q","SPQ7QEPBGNNZTFKVWW697YR00005G7Q0NGNDVK4E","SP0A7JGEHEVGEWKWE6TK65A23V2JVE8Y6K9Y4FPJ","SP33K1VV384NC97T9CX5J0XR7V5AF96JDZ4SCW12D","SP3JVVC4BCXNE58Z655ST72T08H99DWRYJ0WAKH42","SP1202DRPN7M3EBS9G0ZFZG8C1DD5Q7Q2RAF01TWR","SP1RZBPS3ACD89EJRQECDFZBG1TK092XY0QX8EJK","SP26PZG61DH667XCX51TZNBHXM4HG4M6B2HWVM47V"];
const EXCLUDED = { ...Object.fromEntries(HACKERS.map((h) => [h, "hacker"])), [CHARISMA]: "pool (LP holders credited)", [BITFLOW]: "pool (LP holders credited)",
  SP22A5S8P4F56H6ND2XZDSYTJ3VWXP8BERX2CGG2E: "white-hat bot A", SP22PWGQRHTTYS3V22EP2FZ98NNN4R5JTK0NW82F2: "white-hat bot B", SP2SD2W4AQF4G6AA8HH0WV5HAHRP2KY2P0ZZDDGWC: "white-hat bot C" };
const NO_LP_CREDIT = new Set([BURN, CHARISMA, BITFLOW, "SM1793C4R5PZ4NS4VQ4WMP7SKKYVH8JZEWSZ9HCCR", ...HACKERS]);

const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
async function get(url) {
  for (let i = 0; i < 8; i++) {
    const r = await fetch(url);
    if (r.ok) return r.json();
    await sleep(1500 * (i + 1));
  }
  throw new Error("fetch failed " + url);
}
async function everHolders(asset) {
  const all = []; let page;
  for (let off = 0; ; off += 200) {
    page = await get(`${API}/extended/v1/tokens/ft/${asset}/holders?limit=200&offset=${off}`);
    all.push(...page.results.map((r) => r.address));
    if (page.results.length < 200) break;
  }
  return { addrs: [...new Set(all)], supply: BigInt(page.total_supply) };
}
const cache = {};
// Busy contracts (the drained pool) time out on Hiro: null = unknown, derived below as supply - everyone else.
async function balancesAt(addr) {
  if (!(addr in cache)) {
    try { cache[addr] = (await get(`${API}/extended/v1/address/${addr}/balances?until_block=${BLOCK}`)).fungible_tokens; }
    catch { cache[addr] = null; }
  }
  return cache[addr];
}
async function snapshotOf(asset) {
  const { addrs, supply } = await everHolders(asset);
  const out = []; const unknown = [];
  for (let i = 0; i < addrs.length; i += 8) {
    const part = await Promise.all(addrs.slice(i, i + 8).map(async (a) => { const b = await balancesAt(a); return [a, b === null ? null : BigInt(b[asset]?.balance ?? "0")]; }));
    for (const [a, b] of part) { if (b === null) unknown.push(a); else if (b > 0n) out.push({ who: a, bal: b }); }
    process.stderr.write(`\r${asset.split("::")[1]} ${Math.min(i + 8, addrs.length)}/${addrs.length}`);
  }
  process.stderr.write("\n");
  if (unknown.length > 1) throw new Error(`more than one unreadable balance: ${unknown}`);
  if (unknown.length === 1) {
    const rest = supply - out.reduce((s, r) => s + r.bal, 0n);
    console.log(`  ${unknown[0]} unreadable on Hiro, derived as supply - others = ${rest}`);
    if (rest > 0n) out.push({ who: unknown[0], bal: rest, derived: true });
  }
  return { list: out, sum: out.reduce((s, r) => s + r.bal, 0n), supply, everHolders: addrs.length };
}

const fak = await snapshotOf(FAK);
console.log(`FAKFUN at ${BLOCK}: ${fak.list.length} holders (of ${fak.everHolders} ever), sum ${fak.sum}, supply ${fak.supply}`);
if (fak.sum !== fak.supply) console.log(`WARNING: sum != supply, diff ${fak.supply - fak.sum} (holders that left the holders index?)`);
const bal = Object.fromEntries(fak.list.map((r) => [r.who, r.bal]));
const credits = {}; const lpReport = [];
for (const [pool, lpAsset] of Object.entries(LPS)) {
  const lp = await snapshotOf(lpAsset);
  console.log(`${lpAsset} at ${BLOCK}: ${lp.list.length} holders, LP sum ${lp.sum}`);
  const poolFak = bal[pool] ?? 0n;
  for (const { who, bal: l } of lp.list) {
    const share = lp.sum ? (l * poolFak) / lp.sum : 0n;
    const credited = !NO_LP_CREDIT.has(who);
    lpReport.push({ pool, who, lp: l.toString(), lpSupply: lp.sum.toString(), fakfun: share.toString(), credited });
    if (credited) credits[who] = (credits[who] ?? 0n) + share;
  }
}
const excluded = []; const out = {};
for (const { who, bal: b } of fak.list) {
  if (EXCLUDED[who]) { excluded.push({ who, fakfun: b.toString(), reason: EXCLUDED[who] }); continue; }
  out[who] = b;
}
for (const [w, c] of Object.entries(credits)) out[w] = (out[w] ?? 0n) + c;
const rows = Object.entries(out).map(([who, amount]) => ({ who, amount: amount.toString(), held: (bal[who] ?? 0n).toString(), lpCredit: (credits[who] ?? 0n).toString() }))
  .sort((a, b) => (BigInt(b.amount) > BigInt(a.amount) ? 1 : BigInt(b.amount) < BigInt(a.amount) ? -1 : a.who < b.who ? -1 : 1));
const total = rows.reduce((s, r) => s + BigInt(r.amount), 0n);
const meta = { token: FAK, block: BLOCK, holders: fak.list.length, eligible: rows.length, eligibleSum: total.toString(), heldSum: fak.sum.toString(), supply: fak.supply.toString(), takenAt: new Date().toISOString() };
fs.writeFileSync("snapshot/predrain-holders.json", JSON.stringify({ meta, rows }, null, 1));
fs.writeFileSync("snapshot/predrain-excluded.json", JSON.stringify(excluded, null, 1));
fs.writeFileSync("snapshot/predrain-lp-credits.json", JSON.stringify(lpReport, null, 1));
const M = (x) => (Number(BigInt(x)) / 1e14).toFixed(3) + "M";
console.log(JSON.stringify(meta, null, 1));
console.log("excluded:"); for (const e of excluded) console.log("  ", e.reason.padEnd(30), e.who.slice(0, 20), M(e.fakfun));
console.log("LP:"); for (const l of lpReport) console.log("  ", l.pool.split(".")[1].padEnd(28), l.who.slice(0, 20), M(l.fakfun), l.credited ? "credited" : "-");
console.log("top:"); for (const r of rows.slice(0, 15)) console.log("  ", r.who.slice(0, 44).padEnd(46), M(r.amount), BigInt(r.lpCredit) ? "(LP " + M(r.lpCredit) + ")" : "");
console.log("eligible total", M(total));
