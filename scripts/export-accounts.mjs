// Bundles the snapshot outputs into snapshot/accounts.json, the exact file served at
// https://fak.fun/fakfun-reissue/accounts.json (the /m/fakfun-reissue page reads it), with each
// standard address's BNS name (api.bnsv2.com, first valid name) for display only.
// Check: node scripts/export-accounts.mjs && curl -s https://fak.fun/fakfun-reissue/accounts.json | cmp - snapshot/accounts.json
// (BNS names can change between runs; the accounting fields never depend on them.)
import fs from "node:fs";
const r = (f) => JSON.parse(fs.readFileSync(`snapshot/${f}`));
const h = r("fakfun-holders.json");
const reentry = r("reentry.json"), excluded = r("excluded.json"), lp = r("lp-credits.json");
const addrs = [...new Set([...h.rows.map((x) => x.who), ...reentry.map((x) => x.who), ...excluded.map((x) => x.who), ...lp.flatMap((x) => [x.who, x.to])])]
  .filter((a) => a && !a.includes("."));
const bns = {};
const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
for (const a of addrs) {
  for (let i = 0; i < 5; i++) {
    const res = await fetch(`https://api.bnsv2.com/names/address/${a}/valid`);
    if (res.ok) { const n = (await res.json()).names?.[0]?.full_name; if (n) bns[a] = n; break; }
    if (res.status === 404) break;
    await sleep(1000 * (i + 1));
  }
}
fs.writeFileSync("snapshot/accounts.json", JSON.stringify({
  meta: h.meta, holders: h.rows, reentry, excluded, lp,
  drainBlock: 9642398, supply: "100000000000000000", bns,
}));
console.log(`snapshot/accounts.json written, ${Object.keys(bns).length}/${addrs.length} addresses with a BNS name`);
