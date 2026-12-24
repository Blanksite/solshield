import { isSiteLanguage, languageNames, type SiteLanguage } from "@/lib/site-language";
import { agentChatCopy } from "@/lib/agent-chat-copy";
import { NextRequest } from "next/server";
import {
  buildGuardErrorResponse,
  runGuardedCachedOperation,
} from "@/lib/api-guard";
import { corsJson, corsOptionsResponse } from "@/lib/cors";
import { createCacheKeyHash } from "@/lib/scan-cache";
import { VENICE_API_BASE_URL, DEFAULT_VENICE_MODEL } from "@/lib/venice-ai";
import { describeVeniceReply, VENICE_ANSWER_ONLY, warnVeniceFallback } from "@/lib/venice-params";

const SOLANA_MAINNET_RPCS = [
  "https://api.mainnet-beta.solana.com",
  "https://solana-rpc.publicnode.com",
];

async function solanaRpcCall<T = unknown>(
  method: string,
  params: unknown[] = []
): Promise<T> {
  let lastError: Error | null = null;
  for (const rpcUrl of SOLANA_MAINNET_RPCS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method,
          params,
        }),
        signal: controller.signal,
        cache: "no-store",
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error.message || "Solana RPC Error");
      return data.result as T;
    } catch (err) {
      lastError =
        err instanceof Error ? err : new Error("Solana Mainnet RPC failed");
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError ?? new Error("Solana Mainnet RPC unavailable");
}

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      question,
      message,
      lang: rawLang,
      language,
      activeScanSummary,
      veniceApiKey: rawVeniceKey,
      apiKey: rawApiKey,
      address,
      forceRefresh,
    } = body as {
      question?: string;
      message?: string;
      lang?: unknown;
      language?: unknown;
      activeScanSummary?: string;
      veniceApiKey?: string;
      apiKey?: string;
      address?: string;
      forceRefresh?: boolean;
    };

    const lang = isSiteLanguage(rawLang) ? rawLang : isSiteLanguage(language) ? language : "en";
    const veniceApiKey = rawVeniceKey || rawApiKey;
    const userQuestion = (question || message || address || "").trim();
    const cleanScanSummary =
      typeof activeScanSummary === "string"
        ? activeScanSummary.trim().slice(0, 800)
        : "";

    if (userQuestion.length > 1500) {
      return corsJson(
        { ok: false, error: agentChatCopy[lang].tooLong },
        { status: 400, req, policy: "web" }
      );
    }

    const cacheKey = createCacheKeyHash(
      JSON.stringify({
        q: userQuestion.toLowerCase(),
        lang,
        activeScanSummary: cleanScanSummary,
      })
    );

    const guarded = await runGuardedCachedOperation(
      req,
      {
        profile: "web-ai",
        byokKey: typeof veniceApiKey === "string" ? veniceApiKey : undefined,
        namespace: "agent-chat",
        cacheKey,
        ttlMs: 10 * 60_000,
        forceRefresh: forceRefresh === true,
      },
      () =>
        computeAgentChatPayload({
          userQuestion,
          lang,
          activeScanSummary: cleanScanSummary,
          veniceApiKey,
        })
    );

    if (!guarded.ok) {
      return buildGuardErrorResponse(guarded);
    }

    return corsJson(
      {
        ...(guarded.value as Record<string, unknown>),
        cached: guarded.cached,
      },
      { req, policy: "web", headers: guarded.headers }
    );
  } catch (err) {
    return corsJson(
      {
        error: err instanceof Error ? err.message : "Agent inspection failed.",
      },
      { status: 400, req, policy: "web" }
    );
  }
}

async function computeAgentChatPayload(params: {
  userQuestion: string;
  lang: SiteLanguage;
  activeScanSummary: string;
  veniceApiKey?: string;
}) {
  const startMs = Date.now();
  const { userQuestion, lang, activeScanSummary, veniceApiKey } = params;
  const t = agentChatCopy[lang];

    // Check if the user pasted a Solana Transaction Signature (80-90 base58 chars)
    const txSigMatch = userQuestion.match(/\b[1-9A-HJ-NP-Za-km-z]{84,90}\b/);
    // Check if the user pasted a base58 Solana address (32-44 chars) in their question or input
    const base58Match = !txSigMatch
      ? userQuestion.match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/)
      : null;
    const addressToInspect = base58Match?.[0] || txSigMatch?.[0] || null;

    // Query LIVE Solana Mainnet RPC for current slot and target account / tx telemetry
    let liveSlot: number | null = null;
    let accountFound = false;
    let accountOwnerProgram: string | null = null;
    let accountExecutable = false;
    let accountLamports: number | null = null;
    let rpcError = false;
    let txTelemetrySummary = "";

    try {
      const slotRes = await solanaRpcCall<number>("getSlot");
      if (typeof slotRes === "number") liveSlot = slotRes;

      if (txSigMatch) {
        const sig = txSigMatch[0];
        const txRes = await solanaRpcCall<{
          slot?: number;
          meta?: {
            fee?: number;
            err?: unknown;
            preBalances?: number[];
            postBalances?: number[];
          };
          transaction?: {
            message?: {
              accountKeys?: (string | { pubkey: string })[];
            };
          };
        } | null>("getTransaction", [
          sig,
          { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 },
        ]);
        if (txRes) {
          accountFound = true;
          const feeLamports = txRes.meta?.fee ?? 5000;
          const statusText = txRes.meta?.err ? t.failed : t.confirmed;
          const keysCount = txRes.transaction?.message?.accountKeys?.length ?? 0;
          const slot = txRes.slot ?? liveSlot;
          txTelemetrySummary = [
            `**${t.status}** · ${statusText} · \`${sig}\``,
            slot == null ? "" : `Slot ${slot.toLocaleString(lang)}`,
            `${t.fee}: ${(feeLamports / 1e9).toFixed(6)} SOL (${feeLamports.toLocaleString(lang)} lamports)`,
            `${t.numAccounts}: ${keysCount}`,
          ].filter(Boolean).join("\n");
        } else {
          txTelemetrySummary = `${t.txMissing}\n\`${sig}\``;
        }
      } else if (base58Match) {
        const targetAddr = base58Match[0];
        const accRes = await solanaRpcCall<{
          value: {
            executable: boolean;
            lamports: number;
            owner: string;
          } | null;
        }>("getAccountInfo", [targetAddr, { encoding: "base64" }]);
        if (accRes?.value) {
          accountFound = true;
          accountOwnerProgram = accRes.value.owner;
          accountExecutable = accRes.value.executable;
          accountLamports = accRes.value.lamports;
        } else {
          accountFound = false;
          accountLamports = 0;
        }
      }
    } catch {
      rpcError = true;
    }

    const latencyMs = Date.now() - startMs;
    const slotText =
      liveSlot !== null
        ? `Solana Mainnet Slot #${liveSlot.toLocaleString(lang)}`
        : "Solana Mainnet RPC";

    // Optional live Venice AI inference if key is provided
    const apiKey =
      veniceApiKey?.trim() || process.env.VENICE_API_KEY?.trim() || "";
    if (apiKey && userQuestion) {
      try {
        const vRes = await fetch(`${VENICE_API_BASE_URL}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          signal: AbortSignal.timeout(20_000),
          cache: "no-store",
          body: JSON.stringify({
            model: DEFAULT_VENICE_MODEL,
            temperature: 0.2,
            max_tokens: 900,
            venice_parameters: VENICE_ANSWER_ONLY,
            messages: [
              {
                role: "system",
                content:
                  `You are the SolShield Live Security Agent powered by Venice AI (zero data retention). Explain Solana transaction risks clearly for a beginner. Respond in ${languageNames[lang]}. Preserve transaction IDs, token symbols, and addresses exactly.`,
              },
              {
                role: "user",
                content: `${
                  activeScanSummary
                    ? `Active Session Scan Context: ${activeScanSummary}. `
                    : "No transaction or token scan loaded in session yet. "
                }Live Solana Slot: ${
                  liveSlot ?? "unavailable"
                }. Live RPC Inspection: ${
                  txTelemetrySummary ||
                  (addressToInspect
                    ? `Address ${addressToInspect} found=${accountFound}, owner=${accountOwnerProgram ?? "none"}, lamports=${accountLamports ?? 0}`
                    : "none")
                }. User question: ${userQuestion}`,
              },
            ],
          }),
        });
        if (!vRes.ok) {
          warnVeniceFallback("agent chat", `HTTP ${vRes.status}`);
        } else {
          const vData = await vRes.json();
          const content = vData?.choices?.[0]?.message?.content?.trim();
          if (!content) {
            warnVeniceFallback("agent chat", describeVeniceReply(vData));
          } else {
            return {
              reply: content,
              liveSlot,
              latencyMs,
              inspectedAddress: addressToInspect,
              mode: "venice-live-api",
              telemetry:
                liveSlot !== null || accountFound
                  ? {
                      slot: liveSlot ?? undefined,
                      inspectedAddress: addressToInspect ?? undefined,
                      accountFound,
                      lamports: accountLamports ?? undefined,
                      solBalance:
                        accountLamports !== null
                          ? (accountLamports / 1e9).toFixed(4)
                          : undefined,
                      ownerProgram: accountOwnerProgram ?? undefined,
                      executable: accountExecutable,
                    }
                  : null,
            };
          }
        }
      } catch (error) {
        warnVeniceFallback("agent chat", error);
        // Fall through to deterministic plain-language response
      }
    }

    const qLower = userQuestion.toLowerCase();
    let reply: string;
    if (txTelemetrySummary) {
      reply = txTelemetrySummary;
    } else if (addressToInspect) {
      const addressLine = `\`${addressToInspect}\` · ${slotText} (${latencyMs} ms)`;
      if (rpcError) {
        reply = `${t.lookupFailed}\n${addressLine}`;
      } else if (!accountFound) {
        reply = `${t.unknown}\n${addressLine}`;
      } else {
        reply = [addressLine, `${t.type}: ${accountExecutable ? t.exec : t.data}`,
          `${t.owner}: \`${accountOwnerProgram}\``, `${t.balance}: ${((accountLamports ?? 0) / 1e9).toFixed(4)} SOL`].join("\n");
      }
    } else if (/phantom|approve|sign|tanda tangan|what happens|apa yang terjadi|goedkeur|onderteken|approuv|skan|wat gebeurt|que se passe/.test(qLower)) {
      reply = activeScanSummary ? `**${t.summary}** (${slotText})\n\n${activeScanSummary}\n\n${t.approve}` : `${t.noScan}\n\n${slotText}`;
    } else if (/venice|private|privasi|privacy|privé|confidential/.test(qLower)) {
      reply = t.privacy;
    } else {
      reply = `${t.guide}\n\n${slotText}${activeScanSummary ? `\n\n**${t.summary}**: ${activeScanSummary}` : ""}`;
    }

    return {
      reply,
      liveSlot,
      latencyMs,
      inspectedAddress: addressToInspect,
      mode: "live-solana-rpc",
      telemetry:
        liveSlot !== null || accountFound
          ? {
              slot: liveSlot ?? undefined,
              inspectedAddress: addressToInspect ?? undefined,
              accountFound,
              lamports: accountLamports ?? undefined,
              solBalance:
                accountLamports !== null
                  ? (accountLamports / 1e9).toFixed(4)
                  : undefined,
              ownerProgram: accountOwnerProgram ?? undefined,
              executable: accountExecutable,
            }
          : null,
      privacyProof: {
        provider: "Venice AI (Zero-Retention)",
        model: DEFAULT_VENICE_MODEL,
        zeroDataRetention: true,
      },
    };
}
