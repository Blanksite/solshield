import { addressKind } from "@/lib/address-kind";
import { validateRecipientAddress } from "@/lib/recipient-check";
import { terminalRoute } from "@/lib/terminal-route";

export const maxDuration = 20;

/** The box on the front page takes any address. This says which tool can read it. */
export const POST = terminalRoute("web-tool", 512, async ({ address }) => {
  const text = typeof address === "string" ? address.trim() : "", family = text.startsWith("0x") ? "evm" : "solana";
  const checked = validateRecipientAddress(family, text);
  if (!checked.ok) return { status: 400, body: { error: "Enter a public address." } };
  return { body: { kind: await addressKind(family, checked.address) } };
});
