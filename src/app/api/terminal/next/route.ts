import { isSiteLanguage } from "@/lib/site-language";
import { cleanCase } from "@/lib/terminal-agent";
import { decideNext } from "@/lib/terminal-decide";
import { takeTerminalStep } from "@/lib/terminal-quota";
import { terminalRoute } from "@/lib/terminal-route";
import { warnVeniceFallback } from "@/lib/venice-params";
import { looksLikeSecret } from "@/lib/wallet-terminal";

export const maxDuration = 30;

/** Picks the next check. Without an answer the page goes on with fixed rules, so this never stops a case. Nothing is stored. */
export const POST = terminalRoute("web-ai", 32_768, async (body, clientIp) => {
  const state = cleanCase(body.state), apiKey = process.env.VENICE_API_KEY?.trim() ?? "";
  if (!state) return { status: 400, body: { error: "Tell us what happened first." } };
  // The page already stops these. Check again so a recovery phrase can never reach the AI.
  if (state.story.some(looksLikeSecret)) return { status: 400, body: { error: "Never share a recovery phrase or private key." } };
  if (!apiKey || await takeTerminalStep(clientIp) !== "ok") return { body: { decision: null } };
  try {
    return { body: { decision: await decideNext({ state, lang: isSiteLanguage(body.lang) ? body.lang : "en", apiKey }) } };
  } catch (error) {
    warnVeniceFallback("terminal agent", error);
    return { body: { decision: null } };
  }
}, "read"); // One story takes about five short steps, so these don't count as five answers. The daily limit still holds.
