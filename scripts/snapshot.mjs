// The committed output (block 9,739,963) is FINAL: a rerun reads the current tip, do not commit it.
// FAKFUN reissue snapshot: every FAKFUN holder at the tip when run (Hiro holders API), minus hackers,
// the pools (white-hat bots keep theirs), plus LP holders credited with their share of each pool's FAKFUN.
// Run: node scripts/snapshot.mjs -> snapshot/fakfun-holders.json, snapshot/excluded.json, snapshot/lp-credits.json
import fs from "node:fs";

const API = process.env.STACKS_API || "https://api.hiro.so";
const TOKEN = "SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.fakfun-faktory::FAKFUN"; // 8 decimals
const CHARISMA = "SP2ZNGJ85ENDY6QRHQ5P2D4FXKGZWCKTB2T0Z55KS.sbtc-fakfun-amm-lp-v1";
const BITFLOW = "SM1793C4R5PZ4NS4VQ4WMP7SKKYVH8JZEWSZ9HCCR.xyk-pool-fakfun-stx-v-1-1";
const PRE = "SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.fakfun-pre-faktory"; // presale seats: unclaimed FAKFUN goes to the seat owners
const B_FAKFUN = "SP22KATK6MJF40987KB2KSZQ6E027HQ0CPP73C9Y.b-fakfun-v1"; // small Charisma launchpad B/FAKFUN pool (2025-07)
const BURN = "SP000000000000000000002Q6VF78";

const HACKERS = [
  "SP100P8RJVYPQNKA5D67VDC7WV5CFE11Z19Q1ZA8T", "SP3T69E8BSP2XNQ6WKBGGY06CC382FFNBF6591VA6",
  "SP1PHQEEWGEEH2WA1Y21TP481597WKHC7JNDS6XHC", "SPTW93WAB5AGTJRDDNGHXPWQAW1YT8XAD5SXZE6Q",
  "SPQ7QEPBGNNZTFKVWW697YR00005G7Q0NGNDVK4E", "SP0A7JGEHEVGEWKWE6TK65A23V2JVE8Y6K9Y4FPJ",
  "SP33K1VV384NC97T9CX5J0XR7V5AF96JDZ4SCW12D", "SP3JVVC4BCXNE58Z655ST72T08H99DWRYJ0WAKH42",
  "SP1202DRPN7M3EBS9G0ZFZG8C1DD5Q7Q2RAF01TWR", "SP1RZBPS3ACD89EJRQECDFZBG1TK092XY0QX8EJK",
  "SP26PZG61DH667XCX51TZNBHXM4HG4M6B2HWVM47V",
];
export const EXCLUDED = {
  ...Object.fromEntries(HACKERS.map((h) => [h, "hacker"])),
  [CHARISMA]: "FAKFUN pool (Charisma, drained) - LP holders credited instead",
  [B_FAKFUN]: "B/FAKFUN pool (Charisma launchpad) - LP holders credited instead",
  [PRE]: "presale contract - unclaimed seats credited to their owners instead (scripts/pre-seats.mjs)",
  "SP673Z4BPB4R73359K9HE55F2X91V5BJTN5SXZ5T.meta-peg-out-endpoint-v2-04": "XLink / ALEX bridge peg-out endpoint - not reissued",
  [BITFLOW]: "Bitflow FAKFUN/STX pool - LP holders credited instead",
};
// LP holders NOT credited: Charisma LP sent to the burn address and the Charisma pool itself.
// Bitflow: every LP holder is credited, and the pool's locked minimum liquidity goes to Bitflow's SM1793 multisig.
const NO_LP_CREDIT = new Set([BURN, CHARISMA, BITFLOW, B_FAKFUN, ...HACKERS]);

async function get(url) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(url);
    if (r.ok) return r.json();
    await new Promise((s) => setTimeout(s, 2000 * (i + 1)));
  }
  throw new Error("fetch failed " + url);
}
async function holders(asset) {
  const all = []; let page;
  for (let off = 0; ; off += 200) {
    page = await get(`${API}/extended/v1/tokens/ft/${asset}/holders?limit=200&offset=${off}`);
    all.push(...page.results);
    if (page.results.length < 200) break;
  }
  if (all.length !== page.total) throw new Error(`holder count mismatch ${asset}`);
  const sum = all.reduce((s, r) => s + BigInt(r.balance), 0n);
  if (sum !== BigInt(page.total_supply)) throw new Error(`balances != supply for ${asset} (diff ${BigInt(page.total_supply) - sum})`);
  return { list: all.map((r) => ({ who: r.address, bal: BigInt(r.balance) })).filter((r) => r.bal > 0n), supply: sum };
}

const tipBefore = (await get(`${API}/v2/info`)).stacks_tip_height;
const fak = await holders(TOKEN);
const bal = Object.fromEntries(fak.list.map((r) => [r.who, r.bal]));
const credits = {}; const lpReport = [];
for (const [pool, lpAsset] of [[CHARISMA, `${CHARISMA}::sBTC-FAKFUN-LP`], [BITFLOW, `${BITFLOW}::pool-token`], [B_FAKFUN, `${B_FAKFUN}::B-FAKFUN`]]) {
  const lp = await holders(lpAsset);
  const poolFak = bal[pool] ?? 0n;
  for (const { who, bal: l } of lp.list) {
    const fakShare = (l * poolFak) / lp.supply;
    // Bitflow's minimum liquidity (LP locked in the pool contract itself) goes to Bitflow's SM1793 multisig
    const to = who === BITFLOW && pool === BITFLOW ? BITFLOW.split(".")[0] : who;
    const credited = !NO_LP_CREDIT.has(to);
    lpReport.push({ pool, who, to, lp: l.toString(), lpSupply: lp.supply.toString(), fakfun: fakShare.toString(), credited });
    if (credited) credits[to] = (credits[to] ?? 0n) + fakShare;
  }
}
const tipAfter = (await get(`${API}/v2/info`)).stacks_tip_height;

const excluded = []; const out = {};
for (const { who, bal: b } of fak.list) {
  if (EXCLUDED[who]) { excluded.push({ who, fakfun: b.toString(), reason: EXCLUDED[who] }); continue; }
  out[who] = b;
}
// fakfun-pre-faktory only pays the old token: credit each seat owner its unclaimed FAKFUN instead
const pre = JSON.parse(fs.readFileSync("snapshot/pre-seats.json"));
const preUnclaimed = pre.rows.reduce((t, r) => t + BigInt(r.unclaimed), 0n);
if (preUnclaimed !== (bal[PRE] ?? 0n)) throw new Error(`pre-seats.json unclaimed ${preUnclaimed} != pre contract balance ${bal[PRE]}: rerun scripts/pre-seats.mjs`);
const preCredits = {};
for (const r of pre.rows) if (BigInt(r.unclaimed) > 0n) preCredits[r.owner] = BigInt(r.unclaimed);
for (const [who, c] of Object.entries(preCredits)) out[who] = (out[who] ?? 0n) + c;
for (const [who, c] of Object.entries(credits)) out[who] = (out[who] ?? 0n) + c;
const rows = Object.entries(out).map(([who, amount]) => ({ who, amount: amount.toString(), held: (bal[who] ?? 0n).toString(), lpCredit: (credits[who] ?? 0n).toString(), preCredit: (preCredits[who] ?? 0n).toString() }))
  .sort((a, b) => (BigInt(b.amount) > BigInt(a.amount) ? 1 : BigInt(b.amount) < BigInt(a.amount) ? -1 : a.who < b.who ? -1 : 1));
const total = rows.reduce((s, r) => s + BigInt(r.amount), 0n);
const meta = { token: TOKEN, tipBefore, tipAfter, holders: fak.list.length, eligible: rows.length, eligibleSum: total.toString(), supply: fak.supply.toString(), takenAt: new Date().toISOString() };
fs.writeFileSync("snapshot/fakfun-holders.json", JSON.stringify({ meta, rows }, null, 1));
fs.writeFileSync("snapshot/excluded.json", JSON.stringify(excluded, null, 1));
fs.writeFileSync("snapshot/lp-credits.json", JSON.stringify(lpReport, null, 1));
const M = (x) => (Number(BigInt(x)) / 1e14).toFixed(3) + "M";
console.log(JSON.stringify(meta, null, 1));
console.log("excluded:"); for (const e of excluded) console.log("  ", e.reason.padEnd(60), M(e.fakfun));
console.log("LP:"); for (const l of lpReport) console.log("  ", l.pool.split(".")[1].padEnd(28), l.who.slice(0, 14), M(l.fakfun), l.credited ? "credited" : "-");
console.log("eligible total", M(total));
