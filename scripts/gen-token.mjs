// Builds contracts/fakfun-faktory-v2.clar from the template:
//  - holders + LP credits from snapshot/fakfun-holders.json (current snapshot)
//  - re-entry list from snapshot/sells-resolved.json: every real seller after the drain started,
//    same deal for everyone (Faktory wallets included), hackers and zero-net routers/arb bots excluded.
// Run: node scripts/gen-token.mjs -> contracts/fakfun-faktory-v2.clar, snapshot/reentry.json
import fs from "node:fs";
const HACKERS = new Set(["SP100P8RJVYPQNKA5D67VDC7WV5CFE11Z19Q1ZA8T","SP3T69E8BSP2XNQ6WKBGGY06CC382FFNBF6591VA6","SP1PHQEEWGEEH2WA1Y21TP481597WKHC7JNDS6XHC","SPTW93WAB5AGTJRDDNGHXPWQAW1YT8XAD5SXZE6Q","SPQ7QEPBGNNZTFKVWW697YR00005G7Q0NGNDVK4E","SP0A7JGEHEVGEWKWE6TK65A23V2JVE8Y6K9Y4FPJ","SP33K1VV384NC97T9CX5J0XR7V5AF96JDZ4SCW12D","SP3JVVC4BCXNE58Z655ST72T08H99DWRYJ0WAKH42","SP1202DRPN7M3EBS9G0ZFZG8C1DD5Q7Q2RAF01TWR","SP1RZBPS3ACD89EJRQECDFZBG1TK092XY0QX8EJK","SP26PZG61DH667XCX51TZNBHXM4HG4M6B2HWVM47V"]);
const BOTS = new Set(["SP22A5S8P4F56H6ND2XZDSYTJ3VWXP8BERX2CGG2E","SP22PWGQRHTTYS3V22EP2FZ98NNN4R5JTK0NW82F2","SP2SD2W4AQF4G6AA8HH0WV5HAHRP2KY2P0ZZDDGWC"]);

const snap = JSON.parse(fs.readFileSync("snapshot/fakfun-holders.json"));
const holders = snap.rows.filter((r) => BigInt(r.amount) > 0n);
const holdersTotal = holders.reduce((s, r) => s + BigInt(r.amount), 0n);

const by = {};
for (const x of JSON.parse(fs.readFileSync("snapshot/sells-resolved.json"))) {
  if (!x.seller || HACKERS.has(x.seller) || BOTS.has(x.seller)) continue;
  const b = (by[x.seller] ??= { fakfun: 0n, sbtc: 0n, stx: 0n, txs: [] });
  b.fakfun += BigInt(x.fakfunSold); b.sbtc += BigInt(x.sbtcIn); b.stx += BigInt(x.stxIn); b.txs.push(x.tx);
}
const reentry = Object.entries(by).filter(([, b]) => b.fakfun > 0n)
  .map(([who, b]) => ({ who, fakfun: b.fakfun.toString(), sbtc: (b.sbtc > 0n ? b.sbtc : 0n).toString(), stx: (b.stx > 10000n ? b.stx : 0n).toString(), txs: b.txs }))
  .sort((a, b) => (BigInt(b.fakfun) > BigInt(a.fakfun) ? 1 : -1));
const reentryTotal = reentry.reduce((s, r) => s + BigInt(r.fakfun), 0n);

const lines = holders.map((r) => `        { to: '${r.who}, amount: u${r.amount} }`);
const chunks = [];
for (let i = 0; i < lines.length; i += 200) chunks.push(`    (try! (fold mint-one (list\n${lines.slice(i, i + 200).join("\n")}) (ok true)))`);
const src = fs.readFileSync("contracts/fakfun-faktory-v2.template.clar", "utf8")
  .replaceAll("__SNAPSHOT_BLOCK__", String(snap.meta.tipBefore))
  .replaceAll("__HOLDERS_TOTAL__", holdersTotal.toString())
  .replace("__HOLDERS__", String(holders.length))
  .replace("__HOLDER_MINTS__", chunks.join("\n"))
  .replace("__REENTRY_SELLERS__", String(reentry.length))
  .replace("__REENTRY_LIST__", reentry.map((r) => `          '${r.who}`).join("\n"));
fs.writeFileSync("contracts/fakfun-faktory-v2.clar", src);
fs.writeFileSync("snapshot/reentry.json", JSON.stringify(reentry, null, 1));
const M = (x) => (Number(x) / 1e14).toFixed(2) + "M";
console.log(`holders ${holders.length} = ${M(holdersTotal)}, re-entry list ${reentry.length} sellers (up to ${M(reentryTotal)}, minted only if paid), ${src.length} bytes`);
