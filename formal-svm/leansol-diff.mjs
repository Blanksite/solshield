/**
 * 4th-Engine Differential Verifier: MidTermDev/lean-Solana-client (`leansol tx`)
 *
 * Zero-dependency Node.js runner (uses Node built-in Ed25519 crypto + native Solana
 * legacy wire serializer) that runs the exact same 13 SolShield PolicyGuard sBPF v3
 * (`solshield_policy.so`) test scenarios verified by LiteSVM 0.18.2 and
 * aeyakovenko/lean-svm-jit against `leansol-x86_64-linux` (v0.19.0).
 *
 * Usage:
 *   node formal-svm/leansol-diff.mjs <path-to-leansol-binary> <path-to-solshield_policy.so>
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const POLICY_SIZE = 64;
const ONE_SOL = 1_000_000_000n;
const B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const TOKEN_2022_PUBKEY = Buffer.from([
  6, 221, 246, 225, 238, 117, 143, 222, 24, 66, 93, 188, 228, 108, 205, 218,
  182, 26, 252, 77, 131, 185, 13, 39, 254, 189, 249, 40, 216, 161, 139, 252,
]);
const TOKEN_2022_BASE58 = base58Encode(TOKEN_2022_PUBKEY);

function base58Encode(buf) {
  let num = BigInt("0x" + (buf.length ? buf.toString("hex") : "00"));
  let out = "";
  while (num > 0n) {
    const rem = Number(num % 58n);
    out = B58_ALPHABET[rem] + out;
    num = num / 58n;
  }
  for (let i = 0; i < buf.length && buf[i] === 0; i++) {
    out = "1" + out;
  }
  return out || "1";
}

function makeEd25519Keypair(seedByte) {
  // PKCS#8 DER wrapper for 32-byte raw Ed25519 seed (RFC 8410)
  const seed = Buffer.alloc(32, seedByte);
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, seed]),
    format: "der",
    type: "pkcs8",
  });
  const spki = crypto
    .createPublicKey(privateKey)
    .export({ format: "der", type: "spki" });
  const pubkey = spki.subarray(spki.length - 32);
  return { privateKey, pubkey, base58: base58Encode(pubkey) };
}

function compactU16(n) {
  const bytes = [];
  let v = n;
  for (;;) {
    let elem = v & 0x7f;
    v >>= 7;
    if (v === 0) {
      bytes.push(elem);
      break;
    }
    bytes.push(elem | 0x80);
  }
  return Buffer.from(bytes);
}

function u64Le(val) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(val), 0);
  return b;
}

/**
 * Serializes a real Ed25519-signed Solana legacy transaction with 1 instruction:
 *   Account 0: feePayer / owner (signer, writable)
 *   Account 1: policyAccount (non-signer, writable)
 *   Account 2: programId (non-signer, read-only)
 */
function buildSignedPolicyTxBase64(signerKp, policyPubkey, programPubkey, ixData) {
  const header = Buffer.from([1, 0, 1]); // 1 required sig, 0 ro-signed, 1 ro-unsigned (programId)
  const recentBlockhash = Buffer.alloc(32, 0);
  const message = Buffer.concat([
    header,
    compactU16(3),
    signerKp.pubkey,
    policyPubkey,
    programPubkey,
    recentBlockhash,
    compactU16(1), // 1 instruction
    Buffer.from([2]), // programId index = 2
    compactU16(2), // 2 account indices
    Buffer.from([0, 1]), // [owner(0), policy(1)]
    compactU16(ixData.length),
    ixData,
  ]);
  const signature = crypto.sign(null, message, signerKp.privateKey);
  const tx = Buffer.concat([compactU16(1), signature, message]);
  return tx.toString("base64");
}

/**
 * Serializes a real Ed25519-signed Solana legacy transaction for op=3 (`VerifyWithMintTlv`):
 *   Account 0: feePayer / owner (signer, writable)
 *   Account 1: policyAccount (non-signer, writable)
 *   Account 2: mintAccount (non-signer, read-only)
 *   Account 3: programId (non-signer, read-only)
 */
function buildSignedPolicyMintTxBase64(signerKp, policyPubkey, mintPubkey, programPubkey, ixData) {
  const header = Buffer.from([1, 0, 2]); // 1 required sig, 0 ro-signed, 2 ro-unsigned (mint, programId)
  const recentBlockhash = Buffer.alloc(32, 0);
  const message = Buffer.concat([
    header,
    compactU16(4),
    signerKp.pubkey,
    policyPubkey,
    mintPubkey,
    programPubkey,
    recentBlockhash,
    compactU16(1), // 1 instruction
    Buffer.from([3]), // programId index = 3
    compactU16(3), // 3 account indices
    Buffer.from([0, 1, 2]), // [owner(0), policy(1), mint(2)]
    compactU16(ixData.length),
    ixData,
  ]);
  const signature = crypto.sign(null, message, signerKp.privateKey);
  const tx = Buffer.concat([compactU16(1), signature, message]);
  return tx.toString("base64");
}

function ixVerifyMintTlv(spendLamports, veniceRisk) {
  return Buffer.concat([Buffer.from([3]), u64Le(spendLamports), Buffer.from([veniceRisk])]);
}

function makeToken2022MintHex(extType, extLen) {
  const buf = Buffer.alloc(166 + 4 + extLen, 0);
  buf[45] = 1; // is_initialized = true
  buf[165] = 1; // ACCT_TYPE_MINT
  buf.writeUInt16LE(extType, 166);
  buf.writeUInt16LE(extLen, 168);
  return buf.toString("hex");
}

function ixInit(maxDaily, maxRisk, blockHooks) {
  return Buffer.concat([Buffer.from([0]), u64Le(maxDaily), Buffer.from([maxRisk, blockHooks])]);
}

function ixSetLock(locked) {
  return Buffer.from([1, locked]);
}

function ixVerifyExec(spendLamports, veniceRisk, hasHook) {
  return Buffer.concat([
    Buffer.from([2]),
    u64Le(spendLamports),
    Buffer.from([veniceRisk, hasHook]),
  ]);
}

export function parseLeansolOutput(stdout) {
  const resultMatch = stdout.match(/^result\s+(.+)$/m);
  const feeMatch = stdout.match(/^fee\s+([\d,]+)\s+lamports/m);
  const unitsMatch = stdout.match(/^units\s+([\d,]+)\s+of\s+([\d,]+)/m);
  const logs = [...stdout.matchAll(/^log\s+(.+)$/gm)].map((m) => m[1].trim());
  const accounts = new Map();
  const lines = stdout.split(/\r?\n/);
  let currentAddr = null;
  for (const line of lines) {
    const accMatch = line.match(/^account\s+([1-9A-HJ-NP-Za-km-z]{32,44})\s+/);
    if (accMatch) {
      currentAddr = accMatch[1];
      accounts.set(currentAddr, { dataHex: null });
      continue;
    }
    if (currentAddr) {
      const dataMatch = line.match(/^\s+data\s+([0-9a-fA-F]+)$/);
      if (dataMatch) {
        accounts.set(currentAddr, { dataHex: dataMatch[1].toLowerCase() });
      }
    }
  }
  return {
    result: resultMatch ? resultMatch[1].trim() : "",
    ok: resultMatch ? resultMatch[1].trim() === "success" : false,
    feeLamports: feeMatch ? Number(feeMatch[1].replace(/,/g, "")) : null,
    units: unitsMatch ? Number(unitsMatch[1].replace(/,/g, "")) : null,
    unitLimit: unitsMatch ? Number(unitsMatch[2].replace(/,/g, "")) : null,
    logs,
    accounts,
  };
}

function runLeansolTx({ leansolBin, soPath, programBase58, txBase64, accounts }) {
  const args = [
    "tx",
    txBase64,
    "--program",
    `${programBase58}=${soPath}`,
    "--full",
  ];
  for (const acc of accounts) {
    args.push(
      "--account",
      `${acc.address}:${acc.owner}:${acc.lamports}:${acc.dataHex}`
    );
  }
  try {
    const stdout = execFileSync(leansolBin, args, {
      encoding: "utf8",
      timeout: 15_000,
    });
    return { exitCode: 0, stdout, stderr: "", parsed: parseLeansolOutput(stdout) };
  } catch (err) {
    const stdout = typeof err.stdout === "string" ? err.stdout : "";
    const stderr = typeof err.stderr === "string" ? err.stderr : "";
    return {
      exitCode: typeof err.status === "number" ? err.status : 1,
      stdout,
      stderr,
      parsed: parseLeansolOutput(stdout),
    };
  }
}

function assert(cond, msg) {
  if (!cond) {
    console.error(`[LEANSOL DIFF FAIL] ${msg}`);
    process.exit(1);
  }
}

function main() {
  const leansolBin = process.argv[2] || process.env.LEANSOL_BIN || "leansol";
  const soPath = path.resolve(
    process.argv[3] || path.join(process.cwd(), "formal-svm", "build", "solshield_policy.so")
  );
  if (!fs.existsSync(soPath)) {
    console.error(`Missing sBPF binary: ${soPath}`);
    process.exit(1);
  }

  const payer = makeEd25519Keypair(1);
  const attacker = makeEd25519Keypair(2);
  const policyKey = makeEd25519Keypair(3);
  const programKey = makeEd25519Keypair(4);
  const safeMintKey = makeEd25519Keypair(5);
  const permDelegateMintKey = makeEd25519Keypair(6);
  const transferHookMintKey = makeEd25519Keypair(7);
  const zeroState = "00".repeat(POLICY_SIZE);

  const run = (signerKp, data, pHex, pOwner = programKey.base58) => {
    const txBase64 = buildSignedPolicyTxBase64(
      signerKp,
      policyKey.pubkey,
      programKey.pubkey,
      data
    );
    const accs = [
      { address: payer.base58, owner: "system", lamports: "10000000000", dataHex: "" },
      { address: attacker.base58, owner: "system", lamports: "10000000000", dataHex: "" },
      { address: policyKey.base58, owner: pOwner, lamports: "10000000", dataHex: pHex },
    ];
    return runLeansolTx({
      leansolBin,
      soPath,
      programBase58: programKey.base58,
      txBase64,
      accounts: accs,
    });
  };

  const runWithMint = (signerKp, data, pHex, mintKp, mintHex) => {
    const txBase64 = buildSignedPolicyMintTxBase64(
      signerKp,
      policyKey.pubkey,
      mintKp.pubkey,
      programKey.pubkey,
      data
    );
    const accs = [
      { address: payer.base58, owner: "system", lamports: "10000000000", dataHex: "" },
      { address: policyKey.base58, owner: programKey.base58, lamports: "10000000", dataHex: pHex },
      { address: mintKp.base58, owner: TOKEN_2022_BASE58, lamports: "10000000", dataHex: mintHex },
    ];
    return runLeansolTx({
      leansolBin,
      soPath,
      programBase58: programKey.base58,
      txBase64,
      accounts: accs,
    });
  };

  console.log("=== SolShield 4th-Engine Differential Suite: MidTermDev/lean-Solana-client (leansol tx) ===");

  const t1 = run(payer, ixInit(5n * ONE_SOL, 101, 1), zeroState);
  assert(!t1.parsed.ok, `01. risk=101 must fail:\n${t1.stdout}\n${t1.stderr}`);
  console.log(`[PASS] 01. Invalid Init (risk=101) rejected      | result=${t1.parsed.result}`);

  const t2 = run(payer, ixInit(0n, 40, 1), zeroState);
  assert(!t2.parsed.ok, `02. cap=0 must fail:\n${t2.stdout}`);
  console.log(`[PASS] 02. Invalid Init (cap=0) rejected         | result=${t2.parsed.result}`);

  const t3 = run(payer, ixInit(5n * ONE_SOL, 40, 1), zeroState);
  assert(t3.parsed.ok, `03. InitializePolicy failed:\n${t3.stdout}\n${t3.stderr}`);
  const stateInit = t3.parsed.accounts.get(policyKey.base58)?.dataHex;
  assert(stateInit && stateInit.length === POLICY_SIZE * 2, `03. Expected 64B post-state, got ${stateInit}`);
  console.log(`[PASS] 03. InitializePolicy (op=0)               | CUs = ${String(t3.parsed.units).padStart(4)} | 64B state initialized`);

  const t4 = run(payer, ixInit(10n * ONE_SOL, 50, 0), stateInit);
  assert(!t4.parsed.ok, `04. Double init must fail:\n${t4.stdout}`);
  console.log(`[PASS] 04. Double Init rejected                  | result=${t4.parsed.result}`);

  const t5 = run(payer, ixVerifyExec(2n * ONE_SOL, 25, 0), stateInit);
  assert(t5.parsed.ok, `05. VerifyAndRecordExec #1 failed:\n${t5.stdout}`);
  const stateExec1 = t5.parsed.accounts.get(policyKey.base58)?.dataHex;
  assert(stateExec1 && stateExec1.length === POLICY_SIZE * 2, "05. Missing 64B state");
  console.log(`[PASS] 05. VerifyAndRecordExec #1 (2 SOL)        | CUs = ${String(t5.parsed.units).padStart(4)} | spent=2.0 SOL, count=1`);

  const t6 = run(payer, ixVerifyExec(3n * ONE_SOL, 40, 0), stateExec1);
  assert(t6.parsed.ok, `06. VerifyAndRecordExec #2 failed:\n${t6.stdout}`);
  const stateExec2 = t6.parsed.accounts.get(policyKey.base58)?.dataHex;
  assert(stateExec2 && stateExec2.length === POLICY_SIZE * 2, "06. Missing 64B state");
  console.log(`[PASS] 06. VerifyAndRecordExec #2 (3 SOL)        | CUs = ${String(t6.parsed.units).padStart(4)} | spent=5.0 SOL (cap), count=2`);

  const t7 = run(payer, ixVerifyExec(1n, 10, 0), stateExec2);
  assert(!t7.parsed.ok, `07. Daily cap overflow must fail:\n${t7.stdout}`);
  console.log(`[PASS] 07. Daily Spend Cap enforced (+1L)        | result=${t7.parsed.result}`);

  const t8 = run(payer, ixVerifyExec((1n << 64n) - 1n, 10, 0), stateExec1);
  assert(!t8.parsed.ok, `08. u64 overflow must fail:\n${t8.stdout}`);
  console.log(`[PASS] 08. u64 Overflow rejected                 | result=${t8.parsed.result}`);

  const t9 = run(payer, ixVerifyExec(1n, 41, 0), stateInit);
  assert(!t9.parsed.ok, `09. risk=41 must fail:\n${t9.stdout}`);
  console.log(`[PASS] 09. Venice Risk Ceiling enforced (41>40)  | result=${t9.parsed.result}`);

  const t10 = run(payer, ixVerifyExec(1n, 10, 1), stateInit);
  assert(!t10.parsed.ok, `10. has_hook=1 must fail:\n${t10.stdout}`);
  console.log(`[PASS] 10. Transfer Hook Guard enforced          | result=${t10.parsed.result}`);

  const t11a = run(payer, ixSetLock(1), stateExec2);
  assert(t11a.parsed.ok, `11a. Lock failed:\n${t11a.stdout}`);
  const stateLocked = t11a.parsed.accounts.get(policyKey.base58)?.dataHex;
  const t11b = run(payer, ixVerifyExec(0n, 0, 0), stateLocked);
  assert(!t11b.parsed.ok, `11b. Exec while locked must fail:\n${t11b.stdout}`);
  const t11c = run(payer, ixSetLock(0), stateLocked);
  assert(t11c.parsed.ok, `11c. Unlock failed:\n${t11c.stdout}`);
  const stateUnlocked = t11c.parsed.accounts.get(policyKey.base58)?.dataHex;
  console.log(`[PASS] 11. Emergency Lock / Unlock (op=1)        | CUs = ${String(t11a.parsed.units).padStart(4)} / ${String(t11c.parsed.units).padStart(4)} | blocked while locked`);

  const t12a = run(attacker, ixSetLock(1), stateUnlocked);
  assert(!t12a.parsed.ok, `12a. Wrong owner signer must fail:\n${t12a.stdout}`);
  const t12b = run(payer, ixInit(5n * ONE_SOL, 40, 1), zeroState, "system");
  assert(!t12b.parsed.ok, `12b. Wrong account owner must fail:\n${t12b.stdout}`);
  console.log(`[PASS] 12. Auth & Ownership hardening            | non-owner & system-owned rejected`);

  const t13a = runWithMint(
    payer,
    ixVerifyMintTlv(0n, 15),
    stateUnlocked,
    permDelegateMintKey,
    makeToken2022MintHex(12, 32)
  );
  assert(!t13a.parsed.ok, `13a. PermanentDelegate Token-2022 mint must fail:\n${t13a.stdout}`);
  const t13b = runWithMint(
    payer,
    ixVerifyMintTlv(0n, 15),
    stateUnlocked,
    transferHookMintKey,
    makeToken2022MintHex(14, 64)
  );
  assert(!t13b.parsed.ok, `13b. TransferHook Token-2022 mint must fail:\n${t13b.stdout}`);
  const t13c = runWithMint(
    payer,
    ixVerifyMintTlv(0n, 15),
    stateUnlocked,
    safeMintKey,
    makeToken2022MintHex(18, 64)
  );
  assert(t13c.parsed.ok, `13c. Safe MetadataPointer Token-2022 mint failed:\n${t13c.stdout}\n${t13c.stderr}`);
  const statePostTlv = t13c.parsed.accounts.get(policyKey.base58)?.dataHex;
  console.log(`[PASS] 13. Token-2022 TLV Gate (op=3)            | CUs = ${String(t13c.parsed.units).padStart(4)} | safe MetadataPointer OK · PermanentDelegate/Hook rejected`);

  const expectedFinal = Buffer.concat([
    payer.pubkey,
    u64Le(5n * ONE_SOL),
    u64Le(5n * ONE_SOL),
    u64Le(3n),
    Buffer.from([40, 1, 0, 1, 0, 0, 0, 0]),
  ]).toString("hex");
  assert(
    statePostTlv === expectedFinal,
    `Final 64B state mismatch!\nExpected: ${expectedFinal}\nActual:   ${statePostTlv}`
  );

  const summary = {
    engine: "MidTermDev/lean-Solana-client (leansol tx v0.19.0)",
    casesPassed: 13,
    casesTotal: 13,
    cus: {
      initializePolicy: t3.parsed.units,
      setEmergencyLock: t11a.parsed.units,
      unlockEmergencyLock: t11c.parsed.units,
      verifyAndRecordExec1: t5.parsed.units,
      verifyAndRecordExec2: t6.parsed.units,
      verifyWithMintTlv: t13c.parsed.units,
    },
    finalStateHex: statePostTlv,
    bitExactParityWithLiteSvmAndLeanSvmJit: statePostTlv === expectedFinal,
  };

  console.log(
    `\n[DIFF PASS] MidTermDev/lean-Solana-client (leansol tx) | 13/13 PASS | CUs = ${summary.cus.initializePolicy}/${summary.cus.setEmergencyLock}/${summary.cus.verifyAndRecordExec1}/${summary.cus.verifyWithMintTlv} | bit-exact 64B state`
  );
  console.log("LEANSOL_DIFF_SUMMARY=" + JSON.stringify(summary));
}

// Run only when executed directly as CLI script
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"))) {
  main();
}
