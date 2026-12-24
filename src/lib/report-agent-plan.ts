import { DEFAULT_VENICE_MODEL, VENICE_API_BASE_URL } from "./venice-ai";
import { describeVeniceReply, VENICE_ANSWER_ONLY, warnVeniceFallback } from "./venice-params";
import { localPlan, questions, type AgentPlan, type AgentRequest, type Check } from "./report-agent";

export async function planReview(input: AgentRequest, apiKey = process.env.VENICE_API_KEY?.trim(), fetcher = fetch): Promise<AgentPlan> {
  const fallback = localPlan(input);
  if (!apiKey || fallback.order.length < 2) return fallback;
  try {
    const response = await fetcher(VENICE_API_BASE_URL + "/chat/completions", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: DEFAULT_VENICE_MODEL, temperature: 0, max_tokens: 400,
        venice_parameters: VENICE_ANSWER_ONLY,
        messages: [
          { role: "system", content: "Plan the reading order of a wallet security review. Use the outcome signals to prioritize evidence relevant to the question. Return only JSON with a single order array containing every supplied check exactly once. For incomplete evidence prioritize coverage. If an approval or outgoing movement is observed, prioritize the relevant check for that question." },
          { role: "user", content: JSON.stringify({ agent: input.agent, question: questions[input.agent][input.focus], signals: input.signals, checks: fallback.order }) },
        ],
      }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json();
    const content = result.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new Error(describeVeniceReply(result));
    const order: unknown = JSON.parse(content.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi, "")).order;
    if (!Array.isArray(order) || order.length !== fallback.order.length || new Set(order).size !== order.length ||
        !order.every((key): key is Check => fallback.order.includes(key))) return fallback;
    return { source: "venice", order };
  } catch (error) {
    warnVeniceFallback("report review planner", error);
    return fallback;
  }
}
