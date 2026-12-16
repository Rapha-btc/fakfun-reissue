// For every FAKFUN sell after the drain started (backend token_trades, maker = contract-caller,
// so routers hide the user), read the tx from chain: the real seller is the tx sender; amounts are
// the sender's own net FAKFUN out and net sBTC / STX in, from the tx's asset events.
// Run: node scripts/resolve-sells.mjs -> snapshot/sells-resolved.json
import fs from "node:fs";
const API = process.env.STACKS_API || "https://api.hiro.so";
const FAK = "SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.fakfun-faktory::FAKFUN";
const SBTC = "SM3VDXK3WZZSA84XXFKAFAF15NNZX32CTSG82JFQ4.sbtc-token::sbtc-token";
const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
async function get(url) { for (let i = 0; i < 8; i++) { const r = await fetch(url); if (r.ok) return r.json(); await sleep(1500 * (i + 1)); } throw new Error(url); }
async function allEvents(txid) {
  const ev = [];
  for (let off = 0; ; off += 50) {
    const p = await get(`${API}/extended/v1/tx/events?tx_id=${txid}&limit=50&offset=${off}`);
    ev.push(...p.events); if (p.events.length < 50) break;
  }
  return ev;
}
const db = JSON.parse(fs.readFileSync("snapshot/db-sells.json"));
const out = [];
for (const s of db) {
  const tx = await get(`${API}/extended/v1/tx/${s.tx_id}`);
  if (tx.tx_status !== "success") { out.push({ tx: s.tx_id, status: tx.tx_status }); continue; }
  const who = tx.sender_address; let fak = 0n, sbtc = 0n, stx = 0n;
  for (const e of await allEvents(s.tx_id)) {
    const a = e.asset; if (!a) continue;
    const amt = BigInt(a.amount ?? 0); const d = (a.recipient === who ? amt : 0n) - (a.sender === who ? amt : 0n);
    if (e.event_type === "fungible_token_asset" && a.asset_id === FAK) fak += d;
    else if (e.event_type === "fungible_token_asset" && a.asset_id === SBTC) sbtc += d;
    else if (e.event_type === "stx_asset") stx += d;
  }
  out.push({ tx: s.tx_id, block: tx.block_height, time: tx.burn_block_time_iso, maker: s.maker, seller: who,
    contract: tx.contract_call?.contract_id, fn: tx.contract_call?.function_name,
    fakfunSold: (-fak).toString(), sbtcIn: sbtc.toString(), stxIn: (stx + BigInt(tx.fee_rate)).toString(), fee: tx.fee_rate });
  process.stderr.write(".");
}
fs.writeFileSync("snapshot/sells-resolved.json", JSON.stringify(out, null, 1));
console.log("\nresolved", out.length);
