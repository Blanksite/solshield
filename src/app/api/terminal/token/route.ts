import { readToken } from "@/lib/read-token";
import { validateRecipientAddress } from "@/lib/recipient-check";
import { terminalRoute } from "@/lib/terminal-route";

export const maxDuration = 30;

/** `facts` is null when the address isn't a token. */
export const POST = terminalRoute("web-tool", 1024, async ({ address, family }) => {
  const kind = family === "evm" || family === "solana" ? family : null;
  const checked = kind && typeof address === "string" ? validateRecipientAddress(kind, address.trim()) : null;
  if (!kind || !checked?.ok) return { status: 400, body: { error: "Enter a public address." } };
  return { body: { facts: await readToken(checked.address, kind) } };
});
