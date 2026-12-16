// The 12M FAKFUN still held by fakfun-pre-faktory are pre-launch seats nobody has claimed yet.
// Each seat = 10M FAKFUN, released by the vesting schedule; claim() pays the seat owner.
// This reads every seat holder's seats and claimed amount, so the unclaimed tokens can be
// reissued straight to the seat owners instead of to the pre contract.
// Run: node scripts/pre-seats.mjs -> snapshot/pre-seats.json
import fs from "node:fs";
import { cvToJSON, hexToCV, principalCV, serializeCV } from "@stacks/transactions";
const API = process.env.STACKS_API || "https://api.hiro.so";
const [ADDR, NAME] = ["SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22", "fakfun-pre-faktory"];
const TOKENS_PER_SEAT = 1000000000000000n;
async function ro(fn, args = []) {
  const r = await fetch(`${API}/v2/contracts/call-read/${ADDR}/${NAME}/${fn}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ sender: ADDR, arguments: args }),
  });
  const j = await r.json(); if (!j.okay) throw new Error(fn + " " + j.cause);
  return cvToJSON(hexToCV(j.result));
}
const hex = (cv) => { const s = serializeCV(cv); return typeof s === "string" ? "0x" + s.replace(/^0x/, "") : "0x" + Buffer.from(s).toString("hex"); };
const status = (await ro("get-contract-status")).value.value;
const tip = (await (await fetch(`${API}/v2/info`)).json());
const rows = [];
for (const h of status["seat-holders"].value) {
  const owner = h.value.owner.value;
  const u = (await ro("get-user-info", [hex(principalCV(owner))])).value.value;
  const seats = BigInt(u["seats-owned"].value), claimed = BigInt(u["amount-claimed"].value);
  rows.push({ owner, seats: seats.toString(), claimed: claimed.toString(), claimable: u["claimable-amount"].value,
    unclaimed: (seats * TOKENS_PER_SEAT - claimed).toString() });
}
const total = rows.reduce((s, r) => s + BigInt(r.unclaimed), 0n);
const meta = { block: tip.stacks_tip_height, burnBlock: tip.burn_block_height, distributionHeight: status["distribution-height"].value,
  seatsTaken: status["total-seats-taken"].value, users: status["total-users"].value, unclaimedTotal: total.toString() };
fs.writeFileSync("snapshot/pre-seats.json", JSON.stringify({ meta, rows }, null, 1));
console.log(meta);
for (const r of rows) console.log(r.owner, "seats", r.seats, "claimed", Number(r.claimed) / 1e14 + "M", "unclaimed", Number(r.unclaimed) / 1e14 + "M");
