// From the repository root: node experiments/aristotle-wallet-incident/parity.cjs
// Tests SolShield's real analyzeEvmIncident & analyzeIncident decoders against
// the Rust Permission vs. Payment specification, and compiles model/src/lib.rs when rustc is available.
require("tsx/cjs");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { TOKEN_PROGRAM_ID } = require("@solana/spl-token");
const { PublicKey } = require("@solana/web3.js");
const bs58 = require("bs58").default || require("bs58");

const { EVM_CHAINS } = require("../../src/lib/evm-security.ts");
const { analyzeEvmIncident } = require("../../src/lib/evm-incident.ts");
const { analyzeIncident } = require("../../src/lib/solana-incident.ts");

const U128_MAX = (1n << 128n) - 1n;
const TEN_THOUSAND_USDC = 10_000_000_000n;
const TWO_HUNDRED_USDC = 200_000_000n;

// --- Pure JS reference matching model/src/lib.rs ---
function applyStep(ledger, step) {
  if (ledger.overflowed || !step.tx_succeeded || !step.matching_wallet || !step.matching_asset) {
    return ledger;
  }
  if (step.kind === "Approval") return { ...ledger, active_allowance: step.amount };
  if (step.kind === "UnlimitedApproval") return { ...ledger, active_allowance: U128_MAX };
  if (step.kind === "Revoke") return { ...ledger, active_allowance: null };
  const nextTotal = ledger.moved_total + step.amount;
  if (nextTotal > U128_MAX) return { ...ledger, overflowed: true };
  if (step.kind === "OwnerTransfer") return { ...ledger, moved_total: nextTotal };
  const nextAllowance =
    ledger.active_allowance === null ? null
      : ledger.active_allowance === U128_MAX ? U128_MAX
      : ledger.active_allowance > step.amount ? ledger.active_allowance - step.amount : 0n;
  return { moved_total: nextTotal, active_allowance: nextAllowance, overflowed: false };
}

function evalPair(first, second) {
  return applyStep(applyStep({ moved_total: 0n, active_allowance: null, overflowed: false }, first), second);
}

// --- Real EVM & Solana decoder fixtures for Permission vs. Payment ---
const hash1 = "0x" + "11".repeat(32);
const hash2 = "0x" + "22".repeat(32);
const blockHash = "0x" + "cd".repeat(32);
const ownerEvm = "0x" + "aa".repeat(20);
const spenderEvm = "0x" + "bb".repeat(20);
const recipientEvm = "0x" + "cc".repeat(20);
const usdcBase = EVM_CHAINS.base.canonicalTokens.find(t => t.symbol === "USDC").address.toLowerCase();
const TRANSFER_SIG = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const APPROVAL_SIG = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const word = hex => hex.replace(/^0x/, "").padStart(64, "0");

function evmMovedOut(report, wallet) {
  return report.transfers
    .filter(t => t.asset === "token" && t.source.toLowerCase() === wallet.toLowerCase())
    .reduce((sum, t) => sum + BigInt(t.rawAmount ?? "0"), 0n);
}

const evmApprovalOnly = analyzeEvmIncident(
  hash1,
  EVM_CHAINS.base,
  {
    transaction: { hash: hash1, from: ownerEvm, to: usdcBase, input: "0x", value: "0x0", blockHash },
    receipt: {
      transactionHash: hash1, blockHash, blockNumber: "0x100", status: "0x1",
      gasUsed: "0x5208", effectiveGasPrice: "0x3b9aca00",
      logs: [{
        address: usdcBase,
        topics: [APPROVAL_SIG, "0x" + word(ownerEvm), "0x" + word(spenderEvm)],
        data: "0x" + word(TEN_THOUSAND_USDC.toString(16)),
      }],
    },
    time: 1_765_000_000,
    tokens: new Map([[usdcBase, { decimals: 6, symbol: "USDC" }]]),
  },
  ownerEvm
);
assert.equal(evmApprovalOnly.approvals.length, 1);
assert.equal(evmApprovalOnly.approvals[0].amount, "10000");
assert.equal(evmApprovalOnly.transfers.length, 0);
assert.equal(evmMovedOut(evmApprovalOnly, ownerEvm), 0n);

const evmLaterTransfer = analyzeEvmIncident(
  hash2,
  EVM_CHAINS.base,
  {
    transaction: {
      hash: hash2, from: spenderEvm, to: usdcBase,
      input: "0x23b872dd" + word(ownerEvm) + word(recipientEvm) + word(TWO_HUNDRED_USDC.toString(16)),
      value: "0x0", blockHash,
    },
    receipt: {
      transactionHash: hash2, blockHash, blockNumber: "0x101", status: "0x1",
      gasUsed: "0x5208", effectiveGasPrice: "0x3b9aca00",
      logs: [{
        address: usdcBase,
        topics: [TRANSFER_SIG, "0x" + word(ownerEvm), "0x" + word(recipientEvm)],
        data: "0x" + word(TWO_HUNDRED_USDC.toString(16)),
      }],
    },
    time: 1_765_000_120,
    tokens: new Map([[usdcBase, { decimals: 6, symbol: "USDC" }]]),
  },
  ownerEvm
);
assert.equal(evmLaterTransfer.transfers.length, 1);
assert.equal(evmLaterTransfer.transfers[0].amount, "200");
assert.equal(evmLaterTransfer.transfers[0].authorityType, "transfer-from");
assert.equal(evmMovedOut(evmLaterTransfer, ownerEvm), TWO_HUNDRED_USDC);

// Solana SPL approve(10,000 USDC) + later delegate transferChecked(200 USDC)
const acct = b => new PublicKey(new Uint8Array(32).fill(b));
const [solOwner, solDelegate, solSource, solDest, solRecipient, solMint] = [2, 3, 4, 5, 6, 7].map(acct);
const solSig = bs58.encode(new Uint8Array(64).fill(9));

function solTx(instructions, beforeOwnerAmt, afterOwnerAmt, afterDestAmt, err = null) {
  return {
    slot: 445_306_800,
    blockTime: 1_765_000_000,
    transaction: {
      signatures: [solSig],
      message: {
        recentBlockhash: acct(10).toBase58(),
        instructions,
        accountKeys: [solOwner, solDelegate, solSource, solDest, solRecipient, solMint].map((pubkey, idx) => ({
          pubkey, signer: idx === 0 || idx === 1, writable: idx >= 2,
        })),
      },
    },
    meta: {
      err, fee: 5000, innerInstructions: [],
      preBalances: [10_000, 50, 2_000_000, 2_000_000, 50, 1_000_000],
      postBalances: [5000, 50, 2_000_000, 2_000_000, 50, 1_000_000],
      preTokenBalances: [
        { accountIndex: 2, owner: solOwner.toBase58(), mint: solMint.toBase58(), uiTokenAmount: { amount: beforeOwnerAmt, decimals: 6, uiAmount: null } },
        { accountIndex: 3, owner: solRecipient.toBase58(), mint: solMint.toBase58(), uiTokenAmount: { amount: "0", decimals: 6, uiAmount: null } },
      ],
      postTokenBalances: [
        { accountIndex: 2, owner: solOwner.toBase58(), mint: solMint.toBase58(), uiTokenAmount: { amount: afterOwnerAmt, decimals: 6, uiAmount: null } },
        { accountIndex: 3, owner: solRecipient.toBase58(), mint: solMint.toBase58(), uiTokenAmount: { amount: afterDestAmt, decimals: 6, uiAmount: null } },
      ],
    },
  };
}

const solApprovalOnly = analyzeIncident(
  solSig,
  solTx(
    [{
      program: "spl-token", programId: TOKEN_PROGRAM_ID,
      parsed: {
        type: "approveChecked",
        info: {
          source: solSource.toBase58(), delegate: solDelegate.toBase58(), owner: solOwner.toBase58(),
          mint: solMint.toBase58(), tokenAmount: { amount: TEN_THOUSAND_USDC.toString(), decimals: 6 },
        },
      },
    }],
    TEN_THOUSAND_USDC.toString(),
    TEN_THOUSAND_USDC.toString(),
    "0"
  ),
  solOwner.toBase58()
);
assert.equal(solApprovalOnly.approvals.length, 1);
assert.equal(solApprovalOnly.approvals[0].amount, "10000");
assert.equal(solApprovalOnly.transfers.length, 0);

const solLaterTransfer = analyzeIncident(
  solSig,
  solTx(
    [{
      program: "spl-token", programId: TOKEN_PROGRAM_ID,
      parsed: {
        type: "transferChecked",
        info: {
          source: solSource.toBase58(), destination: solDest.toBase58(), authority: solDelegate.toBase58(),
          mint: solMint.toBase58(), tokenAmount: { amount: TWO_HUNDRED_USDC.toString(), decimals: 6 },
        },
      },
    }],
    TEN_THOUSAND_USDC.toString(),
    (TEN_THOUSAND_USDC - TWO_HUNDRED_USDC).toString(),
    TWO_HUNDRED_USDC.toString()
  ),
  solOwner.toBase58()
);
assert.equal(solLaterTransfer.transfers.length, 1);
assert.equal(solLaterTransfer.transfers[0].amount, "200");
assert.equal(solLaterTransfer.transfers[0].authorityType, "delegate");

const mk = (kind, amount, ok = true, wallet = true, asset = true) => ({
  tx_succeeded: ok, matching_wallet: wallet, matching_asset: asset, kind, amount,
});

const cases = [
  ["approval of 10,000 USDC alone moves 0 (EVM + Solana decoders agree)", mk("Approval", TEN_THOUSAND_USDC), mk("Approval", TEN_THOUSAND_USDC, false), "moved:0:allow:10000000000:overflow:false"],
  ["approve 10,000 USDC then transfer 200 USDC moves 200 USDC", mk("Approval", TEN_THOUSAND_USDC), mk("SpenderTransfer", TWO_HUNDRED_USDC), "moved:200000000:allow:9800000000:overflow:false"],
  ["unlimited approval alone moves 0", mk("UnlimitedApproval", U128_MAX), mk("Approval", 0n, false), `moved:0:allow:${U128_MAX}:overflow:false`],
  ["unlimited approval then 200 USDC transfer keeps unlimited cap", mk("UnlimitedApproval", U128_MAX), mk("SpenderTransfer", TWO_HUNDRED_USDC), `moved:200000000:allow:${U128_MAX}:overflow:false`],
  ["approval followed by revoke clears cap and moves 0", mk("Approval", TEN_THOUSAND_USDC), mk("Revoke", TEN_THOUSAND_USDC), "moved:0:allow:none:overflow:false"],
  ["transfer without in-window approval still counts exact moved amount", mk("Approval", 0n, false), mk("SpenderTransfer", TWO_HUNDRED_USDC), "moved:200000000:allow:none:overflow:false"],
  ["failed transfer moves 0", mk("Approval", TEN_THOUSAND_USDC), mk("SpenderTransfer", TWO_HUNDRED_USDC, false), "moved:0:allow:10000000000:overflow:false"],
  ["wrong wallet transfer moves 0", mk("Approval", TEN_THOUSAND_USDC), mk("OwnerTransfer", TWO_HUNDRED_USDC, true, false, true), "moved:0:allow:10000000000:overflow:false"],
  ["mismatched asset transfer moves 0", mk("Approval", TEN_THOUSAND_USDC), mk("OwnerTransfer", TWO_HUNDRED_USDC, true, true, false), "moved:0:allow:10000000000:overflow:false"],
  ["u128::MAX transfer overflow sets overflow flag without wraparound", mk("OwnerTransfer", U128_MAX), mk("SpenderTransfer", 1n), `moved:${U128_MAX}:allow:none:overflow:true`],
];

const formatLedger = l =>
  `moved:${l.moved_total}:allow:${l.active_allowance === null ? "none" : l.active_allowance}:overflow:${l.overflowed}`;

const observations = cases.map(([name, first, second, expected]) => {
  const actual = formatLedger(evalPair(first, second));
  assert.equal(actual, expected, name + " (JS spec)");
  return { name, first, second, actual };
});

function hasRustc(cmd) {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const rustc = process.env.RUSTC || "rustc";
if (!hasRustc(rustc)) {
  observations.forEach(({ name, actual }) => console.log(`${name} | TS+JS = ${actual}`));
  console.log(`Real EVM & Solana Permission vs. Payment decoders agreed on 10,000 USDC approve -> 0 moved and 200 USDC transfer -> 200 moved.`);
  console.log(`${observations.length}/${observations.length} TS/JS Wallet Incident checks agreed (rustc not on PATH; native Rust compilation skipped).`);
  process.exit(0);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "solshield-incident-parity-"));
try {
  const modelPath = path.join(__dirname, "model/src/lib.rs").replaceAll("\\", "/");
  const fmtStep = s =>
    `IncidentStep { tx_succeeded: ${s.tx_succeeded}, matching_wallet: ${s.matching_wallet}, matching_asset: ${s.matching_asset}, kind: EventKind::${s.kind}, amount: ${s.amount} }`;
  const rustCases = observations.map(({ first, second }) => `(${fmtStep(first)}, ${fmtStep(second)})`);
  const source = [
    `#[path = ${JSON.stringify(modelPath)}] mod incident_model;`,
    "use incident_model::{evaluate_incident_pair, EventKind, IncidentStep};",
    "fn main() {",
    `  for (a, b) in [${rustCases.join(",\n")}] {`,
    "    let l = evaluate_incident_pair(a, b);",
    '    let allow = match l.active_allowance { Some(v) => v.to_string(), None => "none".to_string() };',
    '    println!("moved:{}:allow:{}:overflow:{}", l.moved_total, allow, l.overflowed);',
    "  }",
    "}",
  ].join("\n");
  fs.writeFileSync(path.join(tmp, "parity.rs"), source);
  const exe = path.join(tmp, process.platform === "win32" ? "parity.exe" : "parity");
  execFileSync(rustc, ["--edition=2021", path.join(tmp, "parity.rs"), "-o", exe], { stdio: "inherit" });
  const rustOut = execFileSync(exe, [], { encoding: "utf8" }).trim().split(/\r?\n/);
  assert.equal(rustOut.length, observations.length);
  observations.forEach(({ name, actual }, idx) => {
    assert.equal(rustOut[idx], actual, name + " (Rust parity)");
    console.log(`${name} | TS+JS = Rust = ${rustOut[idx]}`);
  });
  console.log(`${observations.length}/${observations.length} shared Wallet Incident cases agreed.`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
