import { checkCommand, MAX_COMMAND, SOURCES, type RunSource } from "@/lib/run-check";
import { explainCommand } from "@/lib/run-explain";
import { isSiteLanguage } from "@/lib/site-language";
import { takeCommand } from "@/lib/terminal-quota";
import { terminalRoute } from "@/lib/terminal-route";
import { warnVeniceFallback } from "@/lib/venice-params";
import { looksLikeSecret } from "@/lib/wallet-terminal";

export const maxDuration = 30;

/** Explains a command in plain words. It is read, never run, and nothing is stored. Without an answer the page still has its own rules. */
export const POST = terminalRoute("web-ai", 24_576, async (body, clientIp) => {
  const command = typeof body.command === "string" ? body.command.trim().slice(0, MAX_COMMAND) : "", apiKey = process.env.VENICE_API_KEY?.trim() ?? "";
  if (!command) return { status: 400, body: { error: "Paste the command first." } };
  // The page already stops these. Check again so a recovery phrase can never reach the AI.
  if (looksLikeSecret(command)) return { status: 400, body: { error: "Never share a recovery phrase or private key." } };
  const check = checkCommand(command, SOURCES.find(item => item === body.source) as RunSource | undefined ?? null);
  if (check.level === "none" || !apiKey || await takeCommand(clientIp) !== "ok") return { body: { explained: null } };
  try {
    return { body: { explained: await explainCommand({ command, check, lang: isSiteLanguage(body.lang) ? body.lang : "en", apiKey }) } };
  } catch (error) {
    warnVeniceFallback("command explainer", error);
    return { body: { explained: null } };
  }
});
