import { recentLosses } from "@/lib/recent-losses";
import { validateRecipientAddress } from "@/lib/recipient-check";
import { takeTerminalTrail } from "@/lib/terminal-quota";
import { terminalRoute } from "@/lib/terminal-route";

export const maxDuration = 60;

/** Recent payments that left a wallet with nothing coming back, so its owner can point out the one they didn't make. */
export const POST = terminalRoute("web-tool", 512, async ({ address }, clientIp) => {
  const text = typeof address === "string" ? address.trim() : "", family = text.startsWith("0x") ? "evm" : "solana";
  const checked = validateRecipientAddress(family, text);
  if (!checked.ok) return { status: 400, body: { error: "Enter a public address." } };
  const quota = await takeTerminalTrail(clientIp);
  if (quota !== "ok") return { status: 429, body: { error: "The daily number of money trails is used up.", limit: quota } };
  return { body: { losses: await recentLosses(family, checked.address) } };
});
