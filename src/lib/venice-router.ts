/**
 * Venice AI Multi-Model Security Router (5 Zero-Data-Retention Private Lanes + Private TTS)
 *
 * Routes SolShield security workloads across Venice AI's newest verified private
 * flagship models (`privacy: "private"`, zero data retention) with per-lane env
 * overrides, automatic multi-step failover, native strict JSON Schema support,
 * live Venice Web Search Citations, and reasoning trace extraction.
 */

export const VENICE_ROUTER_API_BASE_URL = "https://api.venice.ai/api/v1";
export const DEFAULT_ROUTER_TIMEOUT_MS = 22_000;
/** Less time than this is not worth starting another model. */
const MIN_FAILOVER_MS = 3_000;

export const VENICE_TTS_PRIMARY_MODEL = "tts-kokoro";
export const VENICE_TTS_FALLBACK_MODEL = "tts-xai-v1";

export type VeniceRoutingLane = "fast" | "deep" | "code" | "vision" | "flagship";

export interface VeniceLaneDefinition {
  lane: VeniceRoutingLane;
  label: string;
  purpose: string;
  defaultPrimaryModel: string;
  defaultFallbackModels: string[];
  envVar: string;
  privacyTier: "private";
  contextTokens: number;
  supportsVision: boolean;
  supportsReasoning: boolean;
  supportsStructuredJson: boolean;
  supportsWebSearch: boolean;
  veniceTrait?: string;
}

export const VENICE_ROUTING_LANES: Record<VeniceRoutingLane, VeniceLaneDefinition> = {
  fast: {
    lane: "fast",
    label: "Fast Triage (1M Ctx)",
    purpose:
      "Ultra-fast pre-sign firewall screening, DeFi intent parsing, and DM triage",
    defaultPrimaryModel: "deepseek-v4-1-flash-1017-uncensored",
    defaultFallbackModels: ["qwen-3-8-27b", "llama-3.3-70b"],
    envVar: "VENICE_MODEL_FAST",
    privacyTier: "private",
    contextTokens: 1_000_000,
    supportsVision: true,
    supportsReasoning: true,
    supportsStructuredJson: true,
    supportsWebSearch: true,
    veniceTrait: "default",
  },
  deep: {
    lane: "deep",
    label: "Deep Forensics (1M Ctx)",
    purpose:
      "Multi-step exploit correlation, BuildCheck synthesis, and deployer lineage",
    defaultPrimaryModel: "kimi-k3-1-pro",
    defaultFallbackModels: ["grok-4-20", "deepseek-v4-1-flash-1017-uncensored"],
    envVar: "VENICE_MODEL_DEEP",
    privacyTier: "private",
    contextTokens: 1_000_000,
    supportsVision: true,
    supportsReasoning: true,
    supportsStructuredJson: true,
    supportsWebSearch: true,
    veniceTrait: "default_reasoning",
  },
  code: {
    lane: "code",
    label: "Contract & ABI Audit (1M Ctx)",
    purpose:
      "Anchor PDA, SPL Token-2022 hooks, and EVM calldata/ABI security review",
    defaultPrimaryModel: "deepseek-v4-pro-0813",
    defaultFallbackModels: ["deepseek-v4-1-flash-1017-uncensored", "kimi-k3-1-pro"],
    envVar: "VENICE_MODEL_CODE",
    privacyTier: "private",
    contextTokens: 1_000_000,
    supportsVision: false,
    supportsReasoning: true,
    supportsStructuredJson: true,
    supportsWebSearch: true,
    veniceTrait: "default_code",
  },
  vision: {
    lane: "vision",
    label: "Private Vision OCR",
    purpose:
      "Rapid screenshot phishing OCR, fake wallet popup inspection, and brand spoofing",
    defaultPrimaryModel: "qwen-3-8-27b",
    defaultFallbackModels: ["grok-4-20", "qwen3-vl-235b-a22b"],
    envVar: "VENICE_MODEL_VISION",
    privacyTier: "private",
    contextTokens: 262_144,
    supportsVision: true,
    supportsReasoning: true,
    supportsStructuredJson: true,
    supportsWebSearch: true,
    veniceTrait: "default_vision",
  },
  flagship: {
    lane: "flagship",
    label: "Flagship Most Intelligent",
    purpose:
      "Highest-intelligence Vision + Reasoning + Live Web Threat Search (Grok-4.7 -> Grok-4.20 Multi-Agent)",
    defaultPrimaryModel: "grok-4-7",
    defaultFallbackModels: ["grok-4-20-multi-agent", "kimi-k3-1-pro"],
    envVar: "VENICE_MODEL_FLAGSHIP",
    privacyTier: "private",
    contextTokens: 500_000,
    supportsVision: true,
    supportsReasoning: true,
    supportsStructuredJson: true,
    supportsWebSearch: true,
    veniceTrait: "most_intelligent",
  },
};

export interface ResolvedVeniceLaneConfig {
  lane: VeniceRoutingLane;
  label: string;
  purpose: string;
  primaryModel: string;
  fallbackModel: string;
  candidateModels: string[];
  privacyTier: "private";
  contextTokens: number;
  supportsVision: boolean;
  supportsReasoning: boolean;
  supportsWebSearch: boolean;
  veniceTrait?: string;
}

export interface VeniceRoutingAttempt {
  model: string;
  ok: boolean;
  status: number | null;
  latencyMs: number;
  /** Why the model stopped. "length" means the answer was cut off. */
  finishReason?: string;
  error?: string;
}

export interface VeniceWebCitation {
  title: string;
  url: string;
  snippet?: string;
}

export interface VeniceRoutingTelemetry {
  lane: VeniceRoutingLane;
  laneLabel: string;
  primaryModel: string;
  fallbackModel: string;
  modelUsed: string;
  fallbackUsed: boolean;
  webSearchEnabled: boolean;
  citationsCount: number;
  attempts: VeniceRoutingAttempt[];
  latencyMs: number;
  privacyMode: "zero-data-retention";
  inferenceMode: "venice-live-api" | "deterministic-fallback";
}

export type VeniceMessageContentPart =
  | { type: "text"; text: string }
  | {
      type: "image_url";
      image_url: {
        url: string;
        detail?: "low" | "high" | "auto";
      };
    };

export interface VeniceChatMessage {
  role: "system" | "user" | "assistant";
  content: string | VeniceMessageContentPart[];
}

export interface VeniceResponseSchemaSpec {
  name: string;
  schema: Record<string, unknown>;
}

export interface VeniceRoutedChatOptions {
  lane: VeniceRoutingLane;
  messages: VeniceChatMessage[];
  apiKey?: string;
  overrideModel?: string;
  temperature?: number;
  maxTokens?: number;
  /** Limit for one model. */
  timeoutMs?: number;
  /** Limit for all models together, so failover cannot outlive the request. */
  totalTimeoutMs?: number;
  /** Return false for a reply the caller cannot use, so the next model gets a try. */
  acceptContent?: (content: string) => boolean;
  enableWebSearch?: "off" | "on" | "auto";
  enableWebCitations?: boolean;
  responseSchema?: VeniceResponseSchemaSpec;
  veniceParameters?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}

export interface VeniceRoutedChatResponse {
  ok: boolean;
  content: string;
  reasoningSummary: string | null;
  webCitations: VeniceWebCitation[];
  rawPayload?: unknown;
  routing: VeniceRoutingTelemetry;
  error?: string;
}

function readEnvModel(envVar: string): string | null {
  const value = process.env[envVar]?.trim();
  return value && value.length > 0 ? value : null;
}

export function resolveVeniceLaneConfig(
  lane: VeniceRoutingLane,
  overrideModel?: string
): ResolvedVeniceLaneConfig {
  const def = VENICE_ROUTING_LANES[lane];
  const envPrimary = readEnvModel(def.envVar);
  const primaryModel = envPrimary ?? def.defaultPrimaryModel;
  const fallbackModel = def.defaultFallbackModels[0] ?? "deepseek-v4-1-flash-1017-uncensored";

  const cleanOverride = overrideModel?.trim();
  const candidates: string[] = [];
  for (const model of [cleanOverride, primaryModel, ...def.defaultFallbackModels]) {
    if (model && !candidates.includes(model)) {
      candidates.push(model);
    }
  }

  return {
    lane,
    label: def.label,
    purpose: def.purpose,
    primaryModel: cleanOverride || primaryModel,
    fallbackModel,
    candidateModels: candidates,
    privacyTier: def.privacyTier,
    contextTokens: def.contextTokens,
    supportsVision: def.supportsVision,
    supportsReasoning: def.supportsReasoning,
    supportsWebSearch: def.supportsWebSearch,
    veniceTrait: def.veniceTrait,
  };
}

export interface PublicVeniceRouterSpec {
  provider: "Venice AI";
  handle: "@VeniceAI";
  privacyMode: "zero-data-retention";
  storagePersisted: false;
  serverKeyConfigured: boolean;
  tts: {
    primaryModel: string;
    fallbackModel: string;
    privacyTier: "private";
  };
  lanes: Array<{
    lane: VeniceRoutingLane;
    label: string;
    purpose: string;
    primaryModel: string;
    fallbackModel: string;
    privacyTier: "private";
    contextTokens: number;
    supportsVision: boolean;
    supportsReasoning: boolean;
    supportsWebSearch: boolean;
    veniceTrait?: string;
  }>;
}

export function getPublicVeniceRouterSpec(): PublicVeniceRouterSpec {
  const lanes = (Object.keys(VENICE_ROUTING_LANES) as VeniceRoutingLane[]).map(
    (lane) => {
      const resolved = resolveVeniceLaneConfig(lane);
      return {
        lane: resolved.lane,
        label: resolved.label,
        purpose: resolved.purpose,
        primaryModel: resolved.primaryModel,
        fallbackModel: resolved.fallbackModel,
        privacyTier: resolved.privacyTier,
        contextTokens: resolved.contextTokens,
        supportsVision: resolved.supportsVision,
        supportsReasoning: resolved.supportsReasoning,
        supportsWebSearch: resolved.supportsWebSearch,
        veniceTrait: resolved.veniceTrait,
      };
    }
  );

  return {
    provider: "Venice AI",
    handle: "@VeniceAI",
    privacyMode: "zero-data-retention",
    storagePersisted: false,
    serverKeyConfigured: Boolean(process.env.VENICE_API_KEY?.trim()),
    tts: {
      primaryModel: VENICE_TTS_PRIMARY_MODEL,
      fallbackModel: VENICE_TTS_FALLBACK_MODEL,
      privacyTier: "private",
    },
    lanes,
  };
}

function normalizeMessageText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (
          part &&
          typeof part === "object" &&
          "text" in part &&
          typeof (part as { text?: unknown }).text === "string"
        ) {
          return (part as { text: string }).text;
        }
        return "";
      })
      .join("\n")
      .trim();
  }
  return "";
}

function extractReasoningSummary(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const msg = (
    payload as {
      choices?: Array<{
        message?: { reasoning_content?: unknown; reasoning?: unknown };
      }>;
    }
  )?.choices?.[0]?.message;
  const raw =
    typeof msg?.reasoning_content === "string"
      ? msg.reasoning_content
      : typeof msg?.reasoning === "string"
        ? msg.reasoning
        : "";
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.length > 480 ? `${cleaned.slice(0, 477)}...` : cleaned;
}

function extractVeniceWebCitations(payload: unknown): VeniceWebCitation[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as {
    venice_parameters?: { web_search_citations?: unknown };
    citations?: unknown;
  };

  const rawList = Array.isArray(root?.venice_parameters?.web_search_citations)
    ? root.venice_parameters.web_search_citations
    : Array.isArray(root?.citations)
      ? root.citations
      : [];

  const seen = new Set<string>();
  const citations: VeniceWebCitation[] = [];

  for (const item of rawList) {
    if (typeof item === "string") {
      const url = item.trim();
      if (/^https?:\/\//i.test(url) && !seen.has(url)) {
        seen.add(url);
        citations.push({ title: url, url });
      }
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const obj = item as {
      url?: unknown;
      title?: unknown;
      content?: unknown;
      snippet?: unknown;
    };
    const url = typeof obj.url === "string" ? obj.url.trim() : "";
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const title =
      typeof obj.title === "string" && obj.title.trim().length > 0
        ? obj.title.trim().slice(0, 140)
        : url;
    const snippetRaw =
      typeof obj.snippet === "string"
        ? obj.snippet
        : typeof obj.content === "string"
          ? obj.content
          : "";
    const snippet = snippetRaw.replace(/\s+/g, " ").trim().slice(0, 220);
    citations.push({
      title,
      url,
      ...(snippet ? { snippet } : {}),
    });
    if (citations.length >= 6) break;
  }

  return citations;
}

/**
 * Extracts and parses a JSON object from an LLM reply, tolerating ```json fences,
 * <think>...</think> reasoning blocks, or leading/trailing prose.
 */
export function extractJsonObject<T = Record<string, unknown>>(
  rawText: string
): T | null {
  const withoutThink = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!withoutThink) return null;

  const fenceMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : withoutThink;

  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as T;
    }
  } catch {
    // Fall through to outermost-brace extraction
  }

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;

  try {
    const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as T;
    }
  } catch {
    return null;
  }

  return null;
}

async function fetchWithAbortTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Executes a zero-data-retention Venice AI Chat Completion call on the specified
 * flagship security lane with automatic failover, optional strict JSON Schema,
 * live Venice Web Search Citations, and reasoning trace extraction.
 */
export async function callVeniceRoutedChat(
  options: VeniceRoutedChatOptions
): Promise<VeniceRoutedChatResponse> {
  const laneConfig = resolveVeniceLaneConfig(options.lane, options.overrideModel);
  const apiKey =
    options.apiKey?.trim() || process.env.VENICE_API_KEY?.trim() || "";
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_ROUTER_TIMEOUT_MS;
  const startedAt = Date.now();
  const webSearchMode = options.enableWebSearch ?? "off";
  const webSearchEnabled = webSearchMode !== "off";

  if (!apiKey) {
    return {
      ok: false,
      content: "",
      reasoningSummary: null,
      webCitations: [],
      error: "No Venice API key configured.",
      routing: {
        lane: laneConfig.lane,
        laneLabel: laneConfig.label,
        primaryModel: laneConfig.primaryModel,
        fallbackModel: laneConfig.fallbackModel,
        modelUsed: `${laneConfig.primaryModel} (Deterministic Pre-Filter)`,
        fallbackUsed: false,
        webSearchEnabled,
        citationsCount: 0,
        attempts: [],
        latencyMs: Date.now() - startedAt,
        privacyMode: "zero-data-retention",
        inferenceMode: "deterministic-fallback",
      },
    };
  }

  const attempts: VeniceRoutingAttempt[] = [];
  let lastError = "Venice inference failed.";

  for (let i = 0; i < laneConfig.candidateModels.length; i++) {
    const candidateModel = laneConfig.candidateModels[i];
    const attemptStart = Date.now();
    const remainingMs =
      options.totalTimeoutMs === undefined
        ? timeoutMs
        : Math.min(timeoutMs, options.totalTimeoutMs - (attemptStart - startedAt));
    if (i > 0 && remainingMs < MIN_FAILOVER_MS) break;

    const veniceParams: Record<string, unknown> = {
      include_venice_system_prompt: false,
      ...(webSearchEnabled
        ? {
            enable_web_search: webSearchMode,
            enable_web_citations: options.enableWebCitations ?? true,
          }
        : {}),
      ...(options.veniceParameters ?? {}),
    };

    const requestBody: Record<string, unknown> = {
      model: candidateModel,
      temperature: options.temperature ?? 0.1,
      max_tokens: options.maxTokens ?? 1100,
      venice_parameters: veniceParams,
      messages: options.messages,
    };

    // Attach strict JSON schema only on schema-capable models (skip legacy llama-3.3-70b)
    if (
      options.responseSchema &&
      candidateModel !== "llama-3.3-70b" &&
      !candidateModel.startsWith("e2ee-")
    ) {
      requestBody.response_format = {
        type: "json_schema",
        json_schema: {
          name: options.responseSchema.name,
          strict: true,
          schema: options.responseSchema.schema,
        },
      };
    }

    try {
      const response = await fetchWithAbortTimeout(
        fetchImpl,
        `${VENICE_ROUTER_API_BASE_URL}/chat/completions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(requestBody),
        },
        remainingMs
      );

      const attemptLatency = Date.now() - attemptStart;

      if (!response.ok) {
        lastError = `Venice API returned HTTP ${response.status} on ${candidateModel}`;
        attempts.push({
          model: candidateModel,
          ok: false,
          status: response.status,
          latencyMs: attemptLatency,
          error: `HTTP ${response.status}`,
        });
        continue;
      }

      const payload = await response.json();
      const content = normalizeMessageText(
        payload?.choices?.[0]?.message?.content
      );
      const rawFinish = payload?.choices?.[0]?.finish_reason;
      const finishReason = typeof rawFinish === "string" ? rawFinish : undefined;

      if (!content || options.acceptContent?.(content) === false) {
        const error = content ? "Unusable completion content" : "Empty completion content";
        lastError = `${error} from ${candidateModel} (finish: ${finishReason ?? "unknown"})`;
        attempts.push({
          model: candidateModel,
          ok: false,
          status: response.status,
          latencyMs: attemptLatency,
          ...(finishReason ? { finishReason } : {}),
          error,
        });
        continue;
      }

      const reportedModel =
        typeof payload?.model === "string" && payload.model.trim().length > 0
          ? payload.model.trim()
          : candidateModel;
      const webCitations = extractVeniceWebCitations(payload);
      const reasoningSummary = extractReasoningSummary(payload);

      attempts.push({
        model: reportedModel,
        ok: true,
        status: response.status,
        latencyMs: attemptLatency,
        ...(finishReason ? { finishReason } : {}),
      });

      return {
        ok: true,
        content,
        reasoningSummary,
        webCitations,
        rawPayload: payload,
        routing: {
          lane: laneConfig.lane,
          laneLabel: laneConfig.label,
          primaryModel: laneConfig.primaryModel,
          fallbackModel: laneConfig.fallbackModel,
          modelUsed: reportedModel,
          fallbackUsed: i > 0,
          webSearchEnabled,
          citationsCount: webCitations.length,
          attempts,
          latencyMs: Date.now() - startedAt,
          privacyMode: "zero-data-retention",
          inferenceMode: "venice-live-api",
        },
      };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Network or timeout error";
      lastError = `${candidateModel}: ${message}`;
      attempts.push({
        model: candidateModel,
        ok: false,
        status: null,
        latencyMs: Date.now() - attemptStart,
        error: message,
      });
    }
  }

  return {
    ok: false,
    content: "",
    reasoningSummary: null,
    webCitations: [],
    error: lastError,
    routing: {
      lane: laneConfig.lane,
      laneLabel: laneConfig.label,
      primaryModel: laneConfig.primaryModel,
      fallbackModel: laneConfig.fallbackModel,
      modelUsed: `${laneConfig.primaryModel} (Deterministic Fallback)`,
      fallbackUsed: attempts.length > 1,
      webSearchEnabled,
      citationsCount: 0,
      attempts,
      latencyMs: Date.now() - startedAt,
      privacyMode: "zero-data-retention",
      inferenceMode: "deterministic-fallback",
    },
  };
}
