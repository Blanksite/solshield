import { afterEach, describe, expect, it, vi } from "vitest";
import {
  VENICE_ROUTING_LANES,
  callVeniceRoutedChat,
  extractJsonObject,
  getPublicVeniceRouterSpec,
  resolveVeniceLaneConfig,
} from "../src/lib/venice-router";

const ORIGINAL_ENV = {
  VENICE_API_KEY: process.env.VENICE_API_KEY,
  VENICE_MODEL_FAST: process.env.VENICE_MODEL_FAST,
  VENICE_MODEL_DEEP: process.env.VENICE_MODEL_DEEP,
  VENICE_MODEL_CODE: process.env.VENICE_MODEL_CODE,
  VENICE_MODEL_VISION: process.env.VENICE_MODEL_VISION,
};

afterEach(() => {
  for (const [k, v] of Object.entries(ORIGINAL_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("Venice Multi-Model Security Router", () => {
  it("resolves all 4 private lanes with verified zero-data-retention defaults", () => {
    delete process.env.VENICE_MODEL_FAST;
    delete process.env.VENICE_MODEL_DEEP;
    delete process.env.VENICE_MODEL_CODE;
    delete process.env.VENICE_MODEL_VISION;

    expect(resolveVeniceLaneConfig("fast").primaryModel).toBe(
      VENICE_ROUTING_LANES.fast.defaultPrimaryModel
    );
    expect(resolveVeniceLaneConfig("deep").primaryModel).toBe("kimi-k3");
    expect(resolveVeniceLaneConfig("code").primaryModel).toBe(
      "deepseek-v4-pro-0813"
    );
    expect(resolveVeniceLaneConfig("vision").primaryModel).toBe("qwen-3-8-27b");
    expect(resolveVeniceLaneConfig("vision").fallbackModel).toBe(
      "qwen3-vl-235b-a22b"
    );

    const spec = getPublicVeniceRouterSpec();
    expect(spec.privacyMode).toBe("zero-data-retention");
    expect(spec.storagePersisted).toBe(false);
    expect(spec.handle).toBe("@VeniceAI");
    expect(spec.lanes).toHaveLength(4);
    expect(spec.lanes.every((l) => l.privacyTier === "private")).toBe(true);
  });

  it("honors per-lane environment model overrides cleanly", () => {
    process.env.VENICE_MODEL_VISION = "custom-vision-private-v2";
    const resolved = resolveVeniceLaneConfig("vision");
    expect(resolved.primaryModel).toBe("custom-vision-private-v2");
    expect(resolved.candidateModels).toEqual([
      "custom-vision-private-v2",
      "qwen3-vl-235b-a22b",
    ]);
  });

  it("enforces zero-retention parameters and cache: no-store on primary success", async () => {
    const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(init?.cache).toBe("no-store");
      const body = JSON.parse(String(init?.body ?? "{}"));
      expect(body.model).toBe("qwen-3-8-27b");
      expect(body.venice_parameters?.include_venice_system_prompt).toBe(false);
      return new Response(
        JSON.stringify({
          model: "qwen-3-8-27b",
          choices: [{ message: { content: '{"ok":true}' } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const res = await callVeniceRoutedChat({
      lane: "vision",
      apiKey: "venice_test_key",
      messages: [{ role: "user", content: "Check this screen" }],
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    expect(res.routing.lane).toBe("vision");
    expect(res.routing.modelUsed).toBe("qwen-3-8-27b");
    expect(res.routing.fallbackUsed).toBe(false);
    expect(res.routing.inferenceMode).toBe("venice-live-api");
    expect(res.routing.attempts).toHaveLength(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("automatically fails over from primary to fallback model on HTTP 503", async () => {
    let calls = 0;
    const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      calls++;
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (calls === 1) {
        expect(body.model).toBe("qwen-3-8-27b");
        return new Response("Overloaded", { status: 503 });
      }
      expect(body.model).toBe("qwen3-vl-235b-a22b");
      return new Response(
        JSON.stringify({
          model: "qwen3-vl-235b-a22b",
          choices: [{ message: { content: '{"riskScore": 91}' } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const res = await callVeniceRoutedChat({
      lane: "vision",
      apiKey: "venice_test_key",
      messages: [{ role: "user", content: "Inspect screenshot" }],
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    expect(res.routing.fallbackUsed).toBe(true);
    expect(res.routing.modelUsed).toBe("qwen3-vl-235b-a22b");
    expect(res.routing.attempts).toHaveLength(2);
    expect(res.routing.attempts[0].ok).toBe(false);
    expect(res.routing.attempts[1].ok).toBe(true);
  });

  it("returns honest deterministic-fallback telemetry when no API key is present", async () => {
    delete process.env.VENICE_API_KEY;
    const res = await callVeniceRoutedChat({
      lane: "fast",
      messages: [{ role: "user", content: "hello" }],
    });
    expect(res.ok).toBe(false);
    expect(res.routing.inferenceMode).toBe("deterministic-fallback");
    expect(res.routing.attempts).toHaveLength(0);
  });

  it("extracts JSON cleanly from fenced and prose-wrapped replies", () => {
    expect(
      extractJsonObject('Sure! Here you go:\n```json\n{"riskScore":88,"ok":true}\n```')
    ).toEqual({ riskScore: 88, ok: true });
    expect(extractJsonObject("not json at all")).toBeNull();
  });
});
