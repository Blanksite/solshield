import { DEFAULT_VENICE_MODEL, VENICE_API_BASE_URL } from "./venice-ai";
import { describeVeniceReply, VENICE_ANSWER_ONLY, warnVeniceFallback } from "./venice-params";
import { localExplanation, questions, ringVisibility, visibilityFacts, type PrivacyQuestion, type RingOperation } from "./rings-visibility";

export function parsePrivacyQuestion(body: unknown): { operation: RingOperation; question: PrivacyQuestion } | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  if (Object.keys(input).some(k => k !== "operation" && k !== "question")) return null;
  const { operation, question } = input;
  if (operation !== "transfer" && operation !== "withdrawal" && operation !== "unverified") return null;
  if (question !== "overview" && question !== "amount" && question !== "participants") return null;
  return { operation, question };
}

export async function explainRingVisibility(operation: RingOperation, question: PrivacyQuestion,
  apiKey = process.env.VENICE_API_KEY?.trim(), fetchImpl: typeof fetch = fetch) {
  const fallback = { source: "local" as const, text: localExplanation(operation, question) };
  if (!apiKey || operation === "unverified") return fallback;
  const facts = visibilityFacts(operation);
  const notes = {
    ...facts,
    implication: operation === "transfer"
      ? "An observer can still associate the visible addresses with this transaction."
      : "Anyone with the transaction link can inspect the public payment.",
  };
  try {
    const response = await fetchImpl(VENICE_API_BASE_URL + "/chat/completions", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(9000),
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: DEFAULT_VENICE_MODEL, temperature: 0, max_tokens: 300,
        venice_parameters: VENICE_ANSWER_ONLY,
        messages: [
          { role: "system", content: "Answer the selected privacy question using only supplied facts in order of relevance. Return JSON with a facts array containing the matching keys (participants, payment, implication). For overview include participants and payment. Include implication when useful." },
          { role: "user", content: JSON.stringify({ operation, visibility: ringVisibility(operation), question: questions[question], facts: notes }) },
        ],
      }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json();
    const content = result.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error(describeVeniceReply(result));
    const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(content);
    const selection: unknown = JSON.parse(fenced ? fenced[1] : content).facts;
    if (!Array.isArray(selection) || selection.length < 1 || selection.length > 3 ||
      !selection.every((s): s is keyof typeof notes => typeof s === "string" && Object.hasOwn(notes, s))) return fallback;
    const required = question === "overview" ? ["participants", "payment"] : [question === "amount" ? "payment" : "participants"];
    if (!required.every(key => selection.includes(key as keyof typeof notes))) return fallback;
    return { source: "venice" as const, text: [...new Set(selection)].map(key => notes[key]).join(" ") };
  } catch (error) {
    warnVeniceFallback("privacy rings", error);
    return fallback;
  }
}
