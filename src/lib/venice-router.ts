/**
 * Venice AI Multi-Model Security Router (Zero-Data-Retention Private Lanes)
 *
 * Routes SolShield security workloads across verified Venice AI private models
 * (`privacy: "private"`, zero data retention) with per-lane environment overrides,
 * automatic model failover, strict timeouts, and routing telemetry.
 */

export const VENICE_ROUTER_API_BASE_URL = "https://api.venice.ai/api/v1";
export const DEFAULT_ROUTER_TIMEOUT_MS = 18_000;

export type VeniceRoutingLane = "fast" | "deep" | "code" | "vision";

export interface VeniceLaneDefinition {
  lane: VeniceRoutingLane;
  label: string;
  purpose: string;
  defaultPrimaryModel: string;
  defaultFallbackModel: string;
  envVar: string;
  privacyTier: "private";
  supportsVision: boolean;
  supportsStructuredJson: boolean;
}

export const VENICE_ROUTING_LANES: Record<VeniceRoutingLane, VeniceLaneDefinition> = {
  fast: {
    lane: "fast",
    label: "Fast Triage",
    purpose: "Low-latency pre-sign firewall screening, DeFi intent parsing, and DM triage",
    defaultPrimaryModel: "deepseek-v4-1-flash-1017-uncensored",
    defaultFallbackModel: "llama-3.3-70b",
    envVar: "VENICE_MODEL_FAST",
    privacyTier: "private",
    supportsVision: true,
    supportsStructuredJson: true,
  },
  deep: {
    lane: "deep",
    label: "Deep Forensic Reasoning",
    purpose: "Multi-step exploit correlation, launch forensics, and wallet detox synthesis",
    defaultPrimaryModel: "kimi-k3",
    defaultFallbackModel: "llama-3.3-70b",
    envVar: "VENICE_MODEL_DEEP",
    privacyTier: "private",
    supportsVision: true,
    supportsStructuredJson: true,
  },
  code: {
    lane: "code",
    label: "Contract & Instruction Audit",
    purpose: "Anchor PDA, SPL Token-2022 hooks, and EVM ABI/calldata security review",
    defaultPrimaryModel: "deepseek-v4-pro-0813",
    defaultFallbackModel: "llama-3.3-70b",
    envVar: "VENICE_MODEL_CODE",
    privacyTier: "private",
    supportsVision: false,
    supportsStructuredJson: true,
  },
  vision: {
    lane: "vision",
    label: "Multimodal Vision Security",
    purpose: "Screenshot phishing OCR, fake wallet popup inspection, and brand impersonation detection",
    defaultPrimaryModel: "qwen-3-8-27b",
    defaultFallbackModel: "qwen3-vl-235b-a22b",
    envVar: "VENICE_MODEL_VISION",
    privacyTier: "private",
    supportsVision: true,
    supportsStructuredJson: true,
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
  supportsVision: boolean;
}

export interface VeniceRoutingAttempt {
  model: string;
  ok: boolean;
  status: number | null;
  latencyMs: number;
  error?: string;
}

export interface VeniceRoutingTelemetry {
  lane: VeniceRoutingLane;
  laneLabel: string;
  primaryModel: string;
  fallbackModel: string;
  modelUsed: string;
  fallbackUsed: boolean;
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

export interface VeniceRoutedChatOptions {
  lane: VeniceRoutingLane;
  messages: VeniceChatMessage[];
  apiKey?: string;
  overrideModel?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  veniceParameters?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}

export interface VeniceRoutedChatResponse {
  ok: boolean;
  content: string;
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
  const fallbackModel = def.defaultFallbackModel;

  const cleanOverride = overrideModel?.trim();
  const candidates: string[] = [];
  for (const model of [cleanOverride, primaryModel, fallbackModel]) {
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
    supportsVision: def.supportsVision,
  };
}

export interface PublicVeniceRouterSpec {
  provider: "Venice AI";
  handle: "@VeniceAI";
  privacyMode: "zero-data-retention";
  storagePersisted: false;
  serverKeyConfigured: boolean;
  lanes: Array<{
    lane: VeniceRoutingLane;
    label: string;
    purpose: string;
    primaryModel: string;
    fallbackModel: string;
    privacyTier: "private";
    supportsVision: boolean;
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
        supportsVision: resolved.supportsVision,
      };
    }
  );

  return {
    provider: "Venice AI",
    handle: "@VeniceAI",
    privacyMode: "zero-data-retention",
    storagePersisted: false,
    serverKeyConfigured: Boolean(process.env.VENICE_API_KEY?.trim()),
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

/**
 * Extracts and parses a JSON object from an LLM reply, tolerating ```json fences
 * or leading/trailing prose without throwing on malformed output.
 */
export function extractJsonObject<T = Record<string, unknown>>(
  rawText: string
): T | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Strip fenced block if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as T;
    }
  } catch {
    // Fall through to balanced-brace extraction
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
 * security lane with automatic failover from primary model -> fallback model.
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

  if (!apiKey) {
    return {
      ok: false,
      content: "",
      error: "No Venice API key configured.",
      routing: {
        lane: laneConfig.lane,
        laneLabel: laneConfig.label,
        primaryModel: laneConfig.primaryModel,
        fallbackModel: laneConfig.fallbackModel,
        modelUsed: `${laneConfig.primaryModel} (Deterministic Pre-Filter)`,
        fallbackUsed: false,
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
          body: JSON.stringify({
            model: candidateModel,
            temperature: options.temperature ?? 0.1,
            max_tokens: options.maxTokens ?? 900,
            venice_parameters: {
              include_venice_system_prompt: false,
              ...(options.veniceParameters ?? {}),
            },
            messages: options.messages,
          }),
        },
        timeoutMs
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

      if (!content) {
        lastError = `Empty completion content from ${candidateModel}`;
        attempts.push({
          model: candidateModel,
          ok: false,
          status: response.status,
          latencyMs: attemptLatency,
          error: "Empty completion content",
        });
        continue;
      }

      const reportedModel =
        typeof payload?.model === "string" && payload.model.trim().length > 0
          ? payload.model.trim()
          : candidateModel;

      attempts.push({
        model: reportedModel,
        ok: true,
        status: response.status,
        latencyMs: attemptLatency,
      });

      return {
        ok: true,
        content,
        rawPayload: payload,
        routing: {
          lane: laneConfig.lane,
          laneLabel: laneConfig.label,
          primaryModel: laneConfig.primaryModel,
          fallbackModel: laneConfig.fallbackModel,
          modelUsed: reportedModel,
          fallbackUsed: i > 0,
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
    error: lastError,
    routing: {
      lane: laneConfig.lane,
      laneLabel: laneConfig.label,
      primaryModel: laneConfig.primaryModel,
      fallbackModel: laneConfig.fallbackModel,
      modelUsed: `${laneConfig.primaryModel} (Deterministic Fallback)`,
      fallbackUsed: attempts.length > 1,
      attempts,
      latencyMs: Date.now() - startedAt,
      privacyMode: "zero-data-retention",
      inferenceMode: "deterministic-fallback",
    },
  };
}
