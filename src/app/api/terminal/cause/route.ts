import { readEvidence } from "@/lib/drain-evidence";
import { takeTerminalTrail } from "@/lib/terminal-quota";
import { terminalRoute } from "@/lib/terminal-route";
import { isSolanaPrivateKey, readTerminalInput } from "@/lib/wallet-terminal";

export const maxDuration = 60;

/** What public records show about how money left a wallet. The questions about the person stay on their own screen. */
export const POST = terminalRoute("web-tool", 1024, async ({ id }, clientIp) => {
  const read = readTerminalInput(typeof id === "string" ? id : "");
  // The page checks this too. A private key must never travel on to a public node.
  if (read.kind !== "transaction" || (!read.id.startsWith("0x") && await isSolanaPrivateKey(read.id))) return { status: 400, body: { error: "Enter a transaction ID." } };
  const quota = await takeTerminalTrail(clientIp);
  if (quota !== "ok") return { status: 429, body: { error: "The daily number of money trails is used up.", limit: quota } };
  const found = await readEvidence(read.id);
  return { body: found === "nothing" ? { evidence: null, reason: "nothing" } : { evidence: found, reason: found ? null : "missing" } };
});
