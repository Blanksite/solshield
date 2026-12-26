import { readTransaction } from "@/lib/read-transaction";
import { terminalRoute } from "@/lib/terminal-route";
import { isSolanaPrivateKey, readTerminalInput } from "@/lib/wallet-terminal";

export const maxDuration = 50;

export const POST = terminalRoute("web-tool", 1024, async ({ id }) => {
  const read = readTerminalInput(typeof id === "string" ? id : "");
  // The page checks this too. A private key must never travel on to a public node.
  if (read.kind !== "transaction" || (!read.id.startsWith("0x") && await isSolanaPrivateKey(read.id))) return { status: 400, body: { error: "Enter a transaction ID." } };
  return { body: await readTransaction(read.id) ?? { facts: null } };
});
