// FAKFUN reissue snapshot: every FAKFUN holder now (Hiro holders API), minus hackers,
// pools and white-hat bots, plus LP holders credited with their share of each pool's FAKFUN.
// Run: node scripts/snapshot.mjs -> snapshot/fakfun-holders.json, snapshot/excluded.json, snapshot/lp-credits.json
import fs from "node:fs";

const API = process.env.STACKS_API || "https://api.hiro.so";
const TOKEN = "SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.fakfun-faktory::FAKFUN"; // 8 decimals
const CHARISMA = "SP2ZNGJ85ENDY6QRHQ5P2D4FXKGZWCKTB2T0Z55KS.sbtc-fakfun-amm-lp-v1";
const BITFLOW = "SM1793C4R5PZ4NS4VQ4WMP7SKKYVH8JZEWSZ9HCCR.xyk-pool-fakfun-stx-v-1-1";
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
  [BITFLOW]: "Bitflow FAKFUN/STX pool - LP holders credited instead",
  SP22A5S8P4F56H6ND2XZDSYTJ3VWXP8BERX2CGG2E: "white-hat bot A",
  SP22PWGQRHTTYS3V22EP2FZ98NNN4R5JTK0NW82F2: "white-hat bot B",
  SP2SD2W4AQF4G6AA8HH0WV5HAHRP2KY2P0ZZDDGWC: "white-hat bot C",
};
// LP holders NOT credited: burnt LP, the pools themselves, Bitflow's own address (decision pending, see README).
const NO_LP_CREDIT = new Set([BURN, CHARISMA, BITFLOW, "SM1793C4R5PZ4NS4VQ4WMP7SKKYVH8JZEWSZ9HCCR", ...HACKERS]);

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
for (const [pool, lpAsset] of [[CHARISMA, `${CHARISMA}::sBTC-FAKFUN-LP`], [BITFLOW, `${BITFLOW}::pool-token`]]) {
  const lp = await holders(lpAsset);
  const poolFak = bal[pool] ?? 0n;
  for (const { who, bal: l } of lp.list) {
    const fakShare = (l * poolFak) / lp.supply;
    const credited = !NO_LP_CREDIT.has(who);
    lpReport.push({ pool, who, lp: l.toString(), lpSupply: lp.supply.toString(), fakfun: fakShare.toString(), credited });
    if (credited) credits[who] = (credits[who] ?? 0n) + fakShare;
  }
}
const tipAfter = (await get(`${API}/v2/info`)).stacks_tip_height;

const excluded = []; const out = {};
for (const { who, bal: b } of fak.list) {
  if (EXCLUDED[who]) { excluded.push({ who, fakfun: b.toString(), reason: EXCLUDED[who] }); continue; }
  out[who] = b;
}
for (const [who, c] of Object.entries(credits)) out[who] = (out[who] ?? 0n) + c;
const rows = Object.entries(out).map(([who, amount]) => ({ who, amount: amount.toString(), held: (bal[who] ?? 0n).toString(), lpCredit: (credits[who] ?? 0n).toString() }))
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
