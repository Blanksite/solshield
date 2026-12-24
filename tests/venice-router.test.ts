import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  VENICE_ROUTING_LANES,
  callVeniceRoutedChat,
  extractJsonObject,
  getPublicVeniceRouterSpec,
  resolveVeniceLaneConfig,
} from "../src/lib/venice-router";
import {
  sanitizeBriefingText,
  synthesizePrivateVeniceVoice,
} from "../src/lib/venice-voice";

const ORIGINAL_ENV = {
  VENICE_API_KEY: process.env.VENICE_API_KEY,
  VENICE_MODEL_FAST: process.env.VENICE_MODEL_FAST,
  VENICE_MODEL_DEEP: process.env.VENICE_MODEL_DEEP,
  VENICE_MODEL_CODE: process.env.VENICE_MODEL_CODE,
  VENICE_MODEL_VISION: process.env.VENICE_MODEL_VISION,
  VENICE_MODEL_FLAGSHIP: process.env.VENICE_MODEL_FLAGSHIP,
};

afterEach(() => {
  for (const [k, v] of Object.entries(ORIGINAL_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("Venice 5-Lane Flagship Multi-Model Security Router", () => {
  it("resolves all 5 flagship private lanes + Private TTS spec", () => {
    delete process.env.VENICE_MODEL_FAST;
    delete process.env.VENICE_MODEL_DEEP;
    delete process.env.VENICE_MODEL_CODE;
    delete process.env.VENICE_MODEL_VISION;
    delete process.env.VENICE_MODEL_FLAGSHIP;

    expect(resolveVeniceLaneConfig("fast").primaryModel).toBe(
      VENICE_ROUTING_LANES.fast.defaultPrimaryModel
    );
    expect(resolveVeniceLaneConfig("deep").primaryModel).toBe("kimi-k3-1-pro");
    expect(resolveVeniceLaneConfig("code").primaryModel).toBe(
      "deepseek-v4-pro-0813"
    );
    expect(resolveVeniceLaneConfig("vision").primaryModel).toBe("qwen-3-8-27b");
    expect(resolveVeniceLaneConfig("flagship").primaryModel).toBe("grok-4-7");
    expect(resolveVeniceLaneConfig("flagship").candidateModels).toEqual([
      "grok-4-7",
      "grok-4-20-multi-agent",
      "kimi-k3-1-pro",
    ]);

    const spec = getPublicVeniceRouterSpec();
    expect(spec.privacyMode).toBe("zero-data-retention");
    expect(spec.storagePersisted).toBe(false);
    expect(spec.handle).toBe("@VeniceAI");
    expect(spec.lanes).toHaveLength(5);
    expect(spec.lanes.every((l) => l.privacyTier === "private")).toBe(true);
    expect(spec.tts.primaryModel).toBe("tts-kokoro");
    expect(spec.tts.fallbackModel).toBe("tts-xai-v1");
  });

  it("honors per-lane environment model overrides cleanly", () => {
    process.env.VENICE_MODEL_FLAGSHIP = "custom-flagship-private-v3";
    const resolved = resolveVeniceLaneConfig("flagship");
    expect(resolved.primaryModel).toBe("custom-flagship-private-v3");
    expect(resolved.candidateModels[0]).toBe("custom-flagship-private-v3");
    expect(resolved.candidateModels).toContain("grok-4-20-multi-agent");
  });

  it("sends strict JSON schema, live Web Search parameters, and extracts citations + reasoning trace", async () => {
    const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(init?.cache).toBe("no-store");
      const body = JSON.parse(String(init?.body ?? "{}"));
      expect(body.model).toBe("grok-4-7");
      expect(body.venice_parameters?.include_venice_system_prompt).toBe(false);
      expect(body.venice_parameters?.enable_web_search).toBe("auto");
      expect(body.venice_parameters?.enable_web_citations).toBe(true);
      expect(body.response_format?.type).toBe("json_schema");
      return new Response(
        JSON.stringify({
          model: "grok-4-7",
          venice_parameters: {
            web_search_citations: [
              {
                title: "ScamSniffer Alert — jup-claim.top",
                url: "https://scamsniffer.io/alerts/jup-claim",
                snippet: "Confirmed Solana drainer lookalike.",
              },
            ],
          },
          choices: [
            {
              message: {
                reasoning_content:
                  "Domain jup-claim.top spoofs jup.ag with urgency language.",
                content: '{"ok":true,"riskScore":94}',
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const res = await callVeniceRoutedChat({
      lane: "flagship",
      apiKey: "venice_test_key",
      enableWebSearch: "auto",
      enableWebCitations: true,
      responseSchema: {
        name: "test_schema",
        schema: { type: "object", properties: { ok: { type: "boolean" } } },
      },
      messages: [{ role: "user", content: "Check this screen" }],
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    expect(res.routing.lane).toBe("flagship");
    expect(res.routing.modelUsed).toBe("grok-4-7");
    expect(res.routing.webSearchEnabled).toBe(true);
    expect(res.routing.citationsCount).toBe(1);
    expect(res.webCitations[0]?.url).toBe(
      "https://scamsniffer.io/alerts/jup-claim"
    );
    expect(res.reasoningSummary).toMatch(/jup-claim\.top/i);
  });

  it("automatically fails over across flagship models (grok-4-7 -> grok-4-20-multi-agent)", async () => {
    let calls = 0;
    const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      calls++;
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (calls === 1) {
        expect(body.model).toBe("grok-4-7");
        return new Response("Overloaded", { status: 503 });
      }
      expect(body.model).toBe("grok-4-20-multi-agent");
      return new Response(
        JSON.stringify({
          model: "grok-4-20-multi-agent",
          choices: [{ message: { content: '{"riskScore": 91}' } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const res = await callVeniceRoutedChat({
      lane: "flagship",
      apiKey: "venice_test_key",
      messages: [{ role: "user", content: "Inspect screenshot" }],
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    expect(res.routing.fallbackUsed).toBe(true);
    expect(res.routing.modelUsed).toBe("grok-4-20-multi-agent");
    expect(res.routing.attempts).toHaveLength(2);
  });

  it("moves to the next model when a reply is cut off, and records why", async () => {
    const replies = [
      { model: "grok-4-20-multi-agent", content: '{"riskScore": 9', finish_reason: "length" },
      { model: "grok-4-7", content: '{"riskScore": 91}', finish_reason: "stop" },
    ];
    let call = 0;
    const res = await callVeniceRoutedChat({
      lane: "flagship",
      apiKey: "venice_test_key",
      overrideModel: "grok-4-20-multi-agent",
      messages: [{ role: "user", content: "Inspect screenshot" }],
      acceptContent: (content) => extractJsonObject(content) !== null,
      fetchImpl: (async () => {
        const { model, content, finish_reason } = replies[call++];
        return Response.json({ model, choices: [{ message: { content }, finish_reason }] });
      }) as unknown as typeof fetch,
    });
    expect(res.ok).toBe(true);
    expect(res.routing.modelUsed).toBe("grok-4-7");
    expect(res.routing.attempts[0]).toMatchObject({ ok: false, finishReason: "length" });
  });

  it("stops failing over once the shared time limit is nearly used up", async () => {
    let calls = 0;
    const res = await callVeniceRoutedChat({
      lane: "flagship",
      apiKey: "venice_test_key",
      messages: [{ role: "user", content: "Inspect screenshot" }],
      totalTimeoutMs: 3_020,
      fetchImpl: (async () => {
        calls++;
        await new Promise((resolve) => setTimeout(resolve, 60));
        return new Response("Busy", { status: 503 });
      }) as unknown as typeof fetch,
    });
    expect(res.ok).toBe(false);
    expect(calls).toBe(1);
  });

  it("turns off hidden reasoning in every file that calls Venice chat directly", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !file.includes("__tests__"))
      .map((file) => join("src", file));
    const callers = files.filter((file) => /API_BASE_URL[^\n]*\/chat\/completions/.test(readFileSync(file, "utf8")));
    expect(callers.length).toBeGreaterThan(8);
    const missing = callers.filter(
      (file) =>
        !file.endsWith("venice-router.ts") &&
        !/VENICE_ANSWER_ONLY|disable_thinking: true/.test(readFileSync(file, "utf8"))
    );
    expect(missing).toEqual([]);
  });

  it("extracts JSON cleanly from fenced and <think>-prefixed replies", () => {
    expect(
      extractJsonObject(
        '<think>Analyzing domain...</think>\n```json\n{"riskScore":88,"ok":true}\n```'
      )
    ).toEqual({ riskScore: 88, ok: true });
    expect(extractJsonObject("not json at all")).toBeNull();
  });

  it("synthesizes private Venice TTS audio with failover from tts-kokoro -> tts-xai-v1", async () => {
    expect(sanitizeBriefingText("**CRITICAL**: Visit https://jup-claim.top/airdrop")).toBe(
      "CRITICAL : Visit jup-claim.top"
    );

    let calls = 0;
    const fakeMp3 = new Uint8Array(512).fill(0x49);
    const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      calls++;
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (calls === 1) {
        expect(body.model).toBe("tts-kokoro");
        return new Response("Busy", { status: 503 });
      }
      expect(body.model).toBe("tts-xai-v1");
      return new Response(fakeMp3, {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    });

    const res = await synthesizePrivateVeniceVoice({
      text: "Critical phishing risk detected. Do not connect your wallet.",
      apiKey: "venice_test_key",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.modelUsed).toBe("tts-xai-v1");
      expect(res.fallbackUsed).toBe(true);
      expect(res.audioBytes.byteLength).toBe(512);
    }
  });
});
