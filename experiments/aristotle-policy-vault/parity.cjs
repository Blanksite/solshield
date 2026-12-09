// From the repository root: node experiments/aristotle-policy-vault/parity.cjs
// Compares the JS/BigInt policy mirror against programs/solshield-policy/src/lib.rs
// constants, and compiles & runs model/src/lib.rs when rustc is available on PATH (or RUSTC).
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const anchorLib = fs.readFileSync(
  path.join(__dirname, "../../programs/solshield-policy/src/lib.rs"),
  "utf8"
);
assert.match(anchorLib, /SECONDS_PER_DAY:\s*i64\s*=\s*86_400/);

const SECONDS_PER_DAY = 86_400n;
const U64_MAX = (1n << 64n) - 1n;
const I64_MIN = -(1n << 63n);
const I64_MAX = (1n << 63n) - 1n;
const ONE_SOL = 1_000_000_000n;

function jsVerifyAndRecord(state, input) {
  if (!state.owner_matches) return { ok: false, error: "UnauthorizedOwner" };
  if (state.emergency_locked) return { ok: false, error: "PolicyEmergencyLocked" };
  if (state.block_unknown_transfer_hooks && input.has_unverified_transfer_hook) {
    return { ok: false, error: "UnverifiedTransferHookBlocked" };
  }
  if (input.venice_risk_score > state.max_allowed_risk_score) {
    return { ok: false, error: "RiskScoreExceedsPolicy" };
  }
  if (state.whitelist_non_empty && !input.target_program_whitelisted) {
    return { ok: false, error: "TargetProgramNotWhitelisted" };
  }

  const elapsed = input.now_timestamp - state.window_start_timestamp;
  if (elapsed < I64_MIN || elapsed > I64_MAX) {
    return { ok: false, error: "ArithmeticOverflow" };
  }

  const [baseSpent, newWindowStart] =
    elapsed >= SECONDS_PER_DAY
      ? [0n, input.now_timestamp]
      : [state.spent_today_lamports, state.window_start_timestamp];

  const newSpent = baseSpent + input.spend_lamports;
  if (newSpent > U64_MAX) return { ok: false, error: "ArithmeticOverflow" };
  if (newSpent > state.max_daily_spend_lamports) {
    return { ok: false, error: "DailySpendLimitExceeded" };
  }

  const newAudited = state.audited_tx_count + 1n;
  if (newAudited > U64_MAX) return { ok: false, error: "ArithmeticOverflow" };

  return {
    ok: true,
    spent_today_lamports: newSpent,
    window_start_timestamp: newWindowStart,
    audited_tx_count: newAudited,
  };
}

const baseState = {
  owner_matches: true,
  max_daily_spend_lamports: ONE_SOL,
  spent_today_lamports: 800_000_000n,
  window_start_timestamp: 1_765_000_000n,
  max_allowed_risk_score: 40,
  block_unknown_transfer_hooks: true,
  emergency_locked: false,
  audited_tx_count: 4n,
  whitelist_non_empty: true,
};

const baseInput = {
  target_program_whitelisted: true,
  spend_lamports: 300_000_000n,
  venice_risk_score: 20,
  has_unverified_transfer_hook: false,
  now_timestamp: 1_765_003_600n,
};

const cases = [
  ["quote-post: 0.8 SOL spent + 0.3 SOL req under 1 SOL cap -> reject", baseState, baseInput, "err:DailySpendLimitExceeded"],
  ["exact remaining cap: 0.8 SOL + 0.2 SOL = 1.0 SOL -> accept", baseState, { ...baseInput, spend_lamports: 200_000_000n }, "ok:1000000000:1765000000:5"],
  ["24h boundary reset at +86400s allows 0.3 SOL", baseState, { ...baseInput, now_timestamp: 1_765_086_400n }, "ok:300000000:1765086400:5"],
  ["one second before 24h reset (+86399s) still rejects 0.3 SOL", baseState, { ...baseInput, now_timestamp: 1_765_086_399n }, "err:DailySpendLimitExceeded"],
  ["unauthorized signer rejects even at zero spend", { ...baseState, owner_matches: false }, { ...baseInput, spend_lamports: 0n }, "err:UnauthorizedOwner"],
  ["emergency lock blocks execution", { ...baseState, emergency_locked: true }, { ...baseInput, spend_lamports: 0n }, "err:PolicyEmergencyLocked"],
  ["unverified Token-2022 transfer hook blocked", baseState, { ...baseInput, has_unverified_transfer_hook: true, spend_lamports: 0n }, "err:UnverifiedTransferHookBlocked"],
  ["unverified hook allowed when policy permits hooks", { ...baseState, block_unknown_transfer_hooks: false }, { ...baseInput, has_unverified_transfer_hook: true, spend_lamports: 100_000_000n }, "ok:900000000:1765000000:5"],
  ["Venice risk score above max_allowed_risk_score rejected", baseState, { ...baseInput, venice_risk_score: 41, spend_lamports: 0n }, "err:RiskScoreExceedsPolicy"],
  ["non-whitelisted target program rejected when whitelist configured", baseState, { ...baseInput, target_program_whitelisted: false, spend_lamports: 0n }, "err:TargetProgramNotWhitelisted"],
  ["empty whitelist permits any program within budget", { ...baseState, whitelist_non_empty: false }, { ...baseInput, target_program_whitelisted: false, spend_lamports: 100_000_000n }, "ok:900000000:1765000000:5"],
  ["u64 addition overflow rejected safely", { ...baseState, max_daily_spend_lamports: U64_MAX, spent_today_lamports: U64_MAX }, { ...baseInput, spend_lamports: 1n }, "err:ArithmeticOverflow"],
];

function formatOutcome(res) {
  return res.ok
    ? `ok:${res.spent_today_lamports}:${res.window_start_timestamp}:${res.audited_tx_count}`
    : `err:${res.error}`;
}

const observations = cases.map(([name, state, input, expected]) => {
  const actual = formatOutcome(jsVerifyAndRecord(state, input));
  assert.equal(actual, expected, name + " (JS spec)");
  return { name, state, input, actual };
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
  observations.forEach(({ name, actual }) => console.log(`${name} | JS = ${actual}`));
  console.log(`${observations.length}/${observations.length} JS/Anchor spec checks agreed (rustc not on PATH; native Rust compilation skipped).`);
  process.exit(0);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "solshield-policy-parity-"));
try {
  const modelPath = path.join(__dirname, "model/src/lib.rs").replaceAll("\\", "/");
  const rustCases = observations.map(({ state, input }) => {
    const s = `PolicyState { owner_matches: ${state.owner_matches}, max_daily_spend_lamports: ${state.max_daily_spend_lamports}, spent_today_lamports: ${state.spent_today_lamports}, window_start_timestamp: ${state.window_start_timestamp}, max_allowed_risk_score: ${state.max_allowed_risk_score}, block_unknown_transfer_hooks: ${state.block_unknown_transfer_hooks}, emergency_locked: ${state.emergency_locked}, audited_tx_count: ${state.audited_tx_count}, whitelist_non_empty: ${state.whitelist_non_empty} }`;
    const i = `ExecutionInput { target_program_whitelisted: ${input.target_program_whitelisted}, spend_lamports: ${input.spend_lamports}, venice_risk_score: ${input.venice_risk_score}, has_unverified_transfer_hook: ${input.has_unverified_transfer_hook}, now_timestamp: ${input.now_timestamp} }`;
    return `(${s}, ${i})`;
  });
  const source = [
    `#[path = ${JSON.stringify(modelPath)}] mod policy_model;`,
    "use policy_model::{verify_and_record_execution, ExecutionInput, PolicyState};",
    "fn main() {",
    `  for (s, i) in [${rustCases.join(",\n")}] {`,
    '    match verify_and_record_execution(&s, &i) {',
    '      Ok(n) => println!("ok:{}:{}:{}", n.spent_today_lamports, n.window_start_timestamp, n.audited_tx_count),',
    '      Err(e) => println!("err:{:?}", e),',
    "    }",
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
    console.log(`${name} | JS = Rust = ${rustOut[idx]}`);
  });
  console.log(`${observations.length}/${observations.length} shared Policy Vault cases agreed.`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
