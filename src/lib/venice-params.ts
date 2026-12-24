/**
 * Shared settings for Venice calls that need a direct answer.
 *
 * Thinking models count hidden reasoning against `max_tokens`. With a small budget they can
 * spend all of it before writing the answer, so the reply comes back empty or cut off and the
 * feature silently serves its local rules instead.
 */
export const VENICE_ANSWER_ONLY = {
  include_venice_system_prompt: false,
  disable_thinking: true,
  strip_thinking_response: true,
} as const;

/** A silent fallback hid a full outage before. Log the reason, never the user's content. */
export function warnVeniceFallback(feature: string, reason: unknown): void {
  const detail = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
  console.warn(`[venice] ${feature} used local rules: ${detail.slice(0, 200)}`);
}

/** Why a reply had no usable content, without quoting the content. */
export function describeVeniceReply(payload: unknown): string {
  const choice = (payload as { choices?: Array<{ finish_reason?: unknown }> } | null)?.choices?.[0];
  return `unusable reply (finish: ${typeof choice?.finish_reason === "string" ? choice.finish_reason : "unknown"})`;
}
