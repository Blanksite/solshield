// Run with Node and Rust with the wasm32-unknown-unknown target.
// Set RUSTC to use a compiler outside PATH. Pass --check to verify inputs.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const artifact = new URL("./wallet-incident.wasm.base64.txt", import.meta.url);
const check = process.argv[2] === "--check";

const compiler = process.env.RUSTC || "rustc";
const version = execFileSync(compiler, ["--version"], { encoding: "utf8" }).trim();
const inputs = ["model/src/lib.rs", "wasm-bridge.rs"];
const hash = createHash("sha256");
for (const file of inputs) {
  hash.update(readFileSync(join(root, file), "utf8").replaceAll("\r\n", "\n"));
  hash.update("\0");
}

const scratch = mkdtempSync(join(tmpdir(), "solshield-incident-wasm-"));
const output = join(scratch, "wallet_incident.wasm");
try {
  execFileSync(compiler, [
    "--edition=2021", "--crate-name", "wallet_incident_bridge", "--crate-type", "cdylib",
    "--target", "wasm32-unknown-unknown", "-C", "opt-level=z", "-C", "panic=abort",
    "-C", "strip=symbols", "-C", "link-arg=-zstack-size=16384",
    "wasm-bridge.rs", "-o", output,
  ], { cwd: root, stdio: "inherit" });
  const bytes = readFileSync(output);
  const summary = [
    "# " + version,
    "# Source SHA-256 (LF, NUL-separated): " + hash.digest("hex"),
    bytes.toString("base64"),
    "",
  ].join("\n");
  if (check) {
    if (readFileSync(artifact, "utf8").replaceAll("\r\n", "\n") !== summary) {
      throw new Error("Compiled Wallet Incident WASM differs from wallet-incident.wasm.base64.txt");
    }
    console.log("Verified Wallet Incident WASM matches fresh build (" + bytes.length + " bytes).");
  } else {
    writeFileSync(artifact, summary);
    console.log("Wrote wallet-incident.wasm.base64.txt (" + bytes.length + " bytes).");
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
