// For every seller in snapshot/sells-resolved.json, every FAKFUN BUY between the drain (block 9,642,398) and the
// snapshot (9,739,963): a tx where the seller's net FAKFUN goes up AND they pay for it (net sBTC out, or net STX out
// beyond the fee). Claims, transfers and LP withdrawals are not buys. gen-token.mjs nets these against the same wallet's later sells, so a
// buy then sell after the drain (e.g. rafico.btc: 78.86M bought for 20,000 sats, sold for 19,559) earns no quota.
// Run: node scripts/resolve-buys.mjs -> snapshot/buys-resolved.json
import fs from "node:fs";
const API = process.env.STACKS_API || "https://api.hiro.so";
const FAK = "SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.fakfun-faktory::FAKFUN";
const SBTC = "SM3VDXK3WZZSA84XXFKAFAF15NNZX32CTSG82JFQ4.sbtc-token::sbtc-token";
const FROM = 9642398, TO = 9739963;
const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
async function get(url) { for (let i = 0; i < 8; i++) { const r = await fetch(url); if (r.ok) return r.json(); await sleep(1500 * (i + 1)); } throw new Error(url); }
// only sellers who can get a quota: hackers and the white-hat bots are left out (as in gen-token.mjs)
const SKIP = new Set(fs.readFileSync("scripts/gen-token.mjs", "utf8").match(/S[PM][0-9A-Z]{38,40}/g));
const sellers = [...new Set(JSON.parse(fs.readFileSync("snapshot/sells-resolved.json")).map((s) => s.seller).filter((s) => s && !SKIP.has(s)))];
const out = [];
for (const who of sellers) {
  for (let off = 0; ; off += 50) {
    const p = await get(`${API}/extended/v1/address/${who}/transactions_with_transfers?limit=50&offset=${off}`);
    let older = false;
    for (const r of p.results) {
      const tx = r.tx;
      if (tx.block_height < FROM) { older = true; break; }
      if (tx.block_height > TO || tx.tx_status !== "success") continue;
      let fak = 0n, sbtc = 0n;
      for (const f of r.ft_transfers ?? []) {
        const d = (f.recipient === who ? BigInt(f.amount) : 0n) - (f.sender === who ? BigInt(f.amount) : 0n);
        if (f.asset_identifier === FAK) fak += d; else if (f.asset_identifier === SBTC) sbtc += d;
      }
      const stx = BigInt(r.stx_received ?? 0) - BigInt(r.stx_sent ?? 0) + (tx.sender_address === who ? BigInt(tx.fee_rate) : 0n);
      if (fak > 0n && (sbtc < 0n || stx < 0n))
        out.push({ tx: tx.tx_id, block: tx.block_height, buyer: who, fn: tx.contract_call?.function_name,
          fakfunBought: fak.toString(), sbtcPaid: (sbtc < 0n ? -sbtc : 0n).toString(), stxPaid: (stx < 0n ? -stx : 0n).toString() });
    }
    if (older || p.results.length < 50) break;
    await sleep(300);
  }
  process.stderr.write(".");
}
fs.writeFileSync("snapshot/buys-resolved.json", JSON.stringify(out, null, 1));
console.log("\nbuys", out.length, out.map((b) => `${b.buyer.slice(0, 8)} ${b.fakfunBought}`).join(", "));
