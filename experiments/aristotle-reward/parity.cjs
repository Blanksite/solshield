// From the repository root: node experiments/aristotle-reward/parity.cjs
// Requires the repository's npm dependencies and rustc on PATH (or RUSTC).
require("tsx/cjs");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const fixture = require("../../tests/fixtures/kamino-harvest-mainnet.json");
const { decodeFarmRewardReceipt } = require("../../src/lib/buildcheck/farm-reward-receipt.ts");

// This fixture has one harvest at instruction index 1, and a single payout.
// Facts below describe that fixed layout and the named mutations. They are
// deliberately not intended as another general Solana parser.
const originalIx = fixture.transaction.transaction.message.instructions[1];
const [payer, , farm, , mint, recipient, vault, treasury, authority, , tokenProgram] = originalIx.accounts;
const originalCredit = "23045016";
function facts(tx) {
  const message = tx.transaction.message;
  const ix = message.instructions[1];
  const rowsFor = (keys, key) => keys.find(row => message.accountKeys[row.accountIndex].pubkey === key);
  const w0 = rowsFor(tx.meta.preTokenBalances, recipient);
  const w1 = rowsFor(tx.meta.postTokenBalances, recipient);
  const v0 = rowsFor(tx.meta.preTokenBalances, vault);
  const v1 = rowsFor(tx.meta.postTokenBalances, vault);
  let reward = 0n, fees = 0n;
  for (const child of tx.meta.innerInstructions.find(g => g.index === 1)?.instructions ?? []) {
    const info = child.parsed?.info;
    if (!info || child.stackHeight !== 2 || child.programId !== tokenProgram ||
        child.parsed.type !== "transferChecked" || info.source !== vault || info.authority !== authority ||
        info.mint !== mint || info.tokenAmount.decimals !== 6) continue;
    if (info.destination === recipient) reward += BigInt(info.tokenAmount.amount);
    if (info.destination === treasury) fees += BigInt(info.tokenAmount.amount);
  }
  return {
    matching_finalized_harvest: fixture.provenance.commitment === "finalized" && tx.meta.err === null &&
      ix?.programId === originalIx.programId && ix?.data === originalIx.data && ix?.accounts?.[2] === farm,
    matching_accounts: ix?.accounts?.[5] === recipient && ix?.accounts?.[6] === vault &&
      w0.owner === w1.owner && w1.owner !== authority && v0.owner === authority && v1.owner === authority &&
      message.accountKeys.some(key => key.pubkey === payer && key.signer),
    matching_asset: [w0,w1,v0,v1].every(row => row.mint === mint && row.uiTokenAmount.decimals === 6),
    wallet_before: w0.uiTokenAmount.amount, wallet_after: w1.uiTokenAmount.amount,
    vault_before: v0.uiTokenAmount.amount, vault_after: v1.uiTokenAmount.amount,
    reward_to_wallet: reward, fees_to_treasury: fees,
  };
}
const transfer = tx => tx.meta.innerInstructions[0].instructions[0].parsed.info;
const addFee = (tx, amount) => {
  const fee = structuredClone(tx.meta.innerInstructions[0].instructions[0]);
  fee.parsed.info.destination = treasury;
  fee.parsed.info.tokenAmount.amount = String(amount);
  tx.meta.innerInstructions[0].instructions.push(fee);
  tx.meta.postTokenBalances[2].uiTokenAmount.amount = String(amount);
};
const cases = [
  ["real finalized Kamino harvest", originalCredit],
  ["deposit into vault only", null, tx => {
    // Replace the harvest with an ordinary public SPL transfer into the farm vault.
    const info = transfer(tx);
    info.source = recipient; info.destination = vault; info.authority = payer;
    tx.transaction.message.instructions[1] = structuredClone(tx.meta.innerInstructions[0].instructions[0]);
    tx.transaction.message.instructions[1].stackHeight = 1;
    tx.meta.innerInstructions = [];
    tx.meta.preTokenBalances[0].uiTokenAmount.amount = originalCredit;
    tx.meta.postTokenBalances[0].uiTokenAmount.amount = "0";
    const opening = BigInt(tx.meta.preTokenBalances[1].uiTokenAmount.amount);
    tx.meta.postTokenBalances[1].uiTokenAmount.amount = String(opening + BigInt(originalCredit));
  }],
  ["treasury fee only", null, tx => {
    transfer(tx).destination = treasury;
    tx.meta.postTokenBalances[0].uiTokenAmount.amount = "0";
    tx.meta.postTokenBalances[2].uiTokenAmount.amount = originalCredit;
  }],
  ["transfer credits unrelated account", null, tx => { transfer(tx).destination = originalIx.accounts[1]; }],
  ["wrong reward mint in recipient balance", null, tx => { tx.meta.postTokenBalances[0].mint = farm; }],
  ["no increase in recipient balance", null, tx => { tx.meta.postTokenBalances[0].uiTokenAmount.amount = "0"; }],
  ["verified reward and independent fee", originalCredit, tx => {
    addFee(tx, 10);
    const opening = BigInt(tx.meta.postTokenBalances[1].uiTokenAmount.amount);
    tx.meta.postTokenBalances[1].uiTokenAmount.amount = String(opening - 10n);
  }],
  ["fee missing from vault debit", null, tx => { addFee(tx, 10); }],
  ["wrong vault authority", null, tx => { tx.meta.postTokenBalances[1].owner = farm; }],
  ["harvest failed", null, tx => { tx.meta.err = "Failed"; }],
  ["transfer belongs to adjacent instruction", null, tx => { tx.meta.innerInstructions[0].index = 0; }],
  ["credited amount short by one base unit", null, tx => {
    tx.meta.postTokenBalances[0].uiTokenAmount.amount = String(BigInt(originalCredit) - 1n);
  }],
];

const observations = cases.map(([name, expected, change]) => {
  const tx = structuredClone(fixture.transaction);
  if (change) change(tx);
  const receipt = decodeFarmRewardReceipt(tx, farm);
  const actual = receipt?.amountRaw ?? null;
  assert.equal(actual, expected, name + " (BuildCheck)");
  if (receipt) {
    assert.equal(receipt.wallet, fixture.transaction.meta.postTokenBalances[0].owner);
    assert.equal(receipt.mint, mint);
    assert.equal(receipt.decimals, 6);
  }
  return { name, actual, evidence: facts(tx) };
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "solshield-reward-parity-"));
try {
  const modelPath = path.join(__dirname, "model/src/lib.rs").replaceAll("\\", "/");
  const samples = observations.map(({evidence}) => "Evidence {" +
    Object.entries(evidence).map(([key, value]) => key + ": " + value).join(", ") + "}");
  const source = [
    "#[path = " + JSON.stringify(modelPath) + "] mod reward_model;",
    "use reward_model::{Evidence, verified_reward};",
    "fn main() {",
    "    for sample in [" + samples.join(",\n") + "] {",
    '        match verified_reward(&sample) { Some(value) => println!("{}", value), None => println!("unverified") }',
    "    }", "}",
  ].join("\n");
  fs.writeFileSync(path.join(tmp, "parity.rs"), source);
  const executable = path.join(tmp, process.platform === "win32" ? "parity.exe" : "parity");
  execFileSync(process.env.RUSTC || "rustc", ["--edition=2021", path.join(tmp, "parity.rs"), "-o", executable], {stdio:"inherit"});
  const rust = execFileSync(executable, [], {encoding:"utf8"}).trim().split(/\r?\n/);
  assert.equal(rust.length, observations.length);
  observations.forEach(({name, actual}, index) => {
    assert.equal(rust[index], actual ?? "unverified", name + " (Rust parity)");
    console.log(name + " | TS = Rust = " + rust[index]);
  });
  console.log(observations.length + "/" + observations.length + " shared examples agreed.");
} finally {
  fs.rmSync(tmp, {recursive:true, force:true});
}
