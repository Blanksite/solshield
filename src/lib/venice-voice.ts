/**
 * SolShield Module #10 — Venice AI Private Voice Security Briefings (Zero-Retention TTS)
 *
 * Synthesizes spoken plain-language security verdicts using Venice AI's private
 * TTS endpoint (`POST https://api.venice.ai/api/v1/audio/speech`), preferring
 * `tts-kokoro` (`privacy: "private"`, voice `af_bella`) with automatic failover
 * to `tts-xai-v1` (`privacy: "private"`, voice `eve`).
 *
 * Security Invariants:
 * - Zero storage / `cache: "no-store"` — audio bytes are streamed straight to the
 *   user's browser and never persisted to disk, logs, or databases.
 * - Strict text length & character sanitization before calling Venice TTS.
 */

import {
  VENICE_ROUTER_API_BASE_URL,
  VENICE_TTS_FALLBACK_MODEL,
  VENICE_TTS_PRIMARY_MODEL,
} from "./venice-router";

export const MAX_VENICE_VOICE_CHARS = 900;
export const MIN_VENICE_VOICE_CHARS = 8;

export interface VeniceVoiceSynthesisOptions {
  text: string;
  voice?: string;
  speed?: number;
  apiKey?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface VeniceVoiceSynthesisSuccess {
  ok: true;
  audioBytes: Uint8Array;
  contentType: string;
  modelUsed: string;
  voiceUsed: string;
  fallbackUsed: boolean;
  latencyMs: number;
}

export interface VeniceVoiceSynthesisFailure {
  ok: false;
  status: number;
  error: string;
}

export type VeniceVoiceSynthesisResult =
  | VeniceVoiceSynthesisSuccess
  | VeniceVoiceSynthesisFailure;

/**
 * Strips markdown symbols, excessive whitespace, and control characters so
 * spoken security briefings sound clean and natural.
 */
export function sanitizeBriefingText(raw: string): string {
  return raw
    .replace(/[`*_#>\[\]]+/g, " ")
    .replace(/https?:\/\/[^\s]+/gi, (u) => {
      try {
        return new URL(u).hostname;
      } catch {
        return "";
      }
    })
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, MAX_VENICE_VOICE_CHARS);
}

export async function synthesizePrivateVeniceVoice(
  options: VeniceVoiceSynthesisOptions
): Promise<VeniceVoiceSynthesisResult> {
  const cleanText = sanitizeBriefingText(options.text || "");
  if (cleanText.length < MIN_VENICE_VOICE_CHARS) {
    return {
      ok: false,
      status: 400,
      error: "Briefing text must be at least 8 characters long.",
    };
  }

  const apiKey =
    options.apiKey?.trim() || process.env.VENICE_API_KEY?.trim() || "";
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      error:
        "No Venice API key configured for Private TTS. Supply your own Venice API key (BYOK) to enable voice briefings.",
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 18_000;
  const speed = Math.max(0.75, Math.min(1.25, options.speed ?? 1.0));
  const startedAt = Date.now();

  const attempts: Array<{ model: string; voice: string }> = [
    {
      model: process.env.VENICE_MODEL_TTS?.trim() || VENICE_TTS_PRIMARY_MODEL,
      voice: options.voice?.trim() || "af_bella",
    },
    {
      model: VENICE_TTS_FALLBACK_MODEL,
      voice: "eve",
    },
  ];

  let lastStatus = 502;
  let lastError = "Venice Private TTS failed.";

  for (let i = 0; i < attempts.length; i++) {
    const { model, voice } = attempts[i];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(`${VENICE_ROUTER_API_BASE_URL}/audio/speech`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          input: cleanText,
          voice,
          response_format: "mp3",
          speed,
        }),
        signal: controller.signal,
        cache: "no-store",
      });

      if (!res.ok) {
        lastStatus = res.status;
        lastError = `Venice TTS (${model}) returned HTTP ${res.status}.`;
        continue;
      }

      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength < 128) {
        lastStatus = 502;
        lastError = `Venice TTS (${model}) returned an empty audio stream.`;
        continue;
      }

      return {
        ok: true,
        audioBytes: buf,
        contentType: res.headers.get("content-type") || "audio/mpeg",
        modelUsed: model,
        voiceUsed: voice,
        fallbackUsed: i > 0,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err: unknown) {
      lastStatus = 504;
      lastError =
        err instanceof Error ? err.message : `Venice TTS (${model}) timed out.`;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    status: lastStatus,
    error: lastError,
  };
}
