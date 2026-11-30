export type Agent = "claim" | "incident";
export const agentNames = { claim: "Airdrop Review", incident: "Wallet Incident Analyst" };
export const questions = {
  claim: { overview: "What should I check first?", assets: "What could move?", permissions: "What could be approved?" },
  incident: { overview: "What happened?", assets: "Where did assets go?", permissions: "Which permissions changed?" },
} as const;
export type Focus = keyof typeof questions.claim;

const checks = {
  claim: ["coverage", "site", "request", "perspective", "movement", "permission", "fee"],
  incident: ["coverage", "perspective", "movement", "permission", "authority", "fee"],
} as const;
export type Check = (typeof checks)[Agent][number];
export type Finding = { check: Check; title: string; details: string[] };
const signals = {
  claim: ["link-only", "unverified", "partial", "simulated", "domain-warning", "request-warning", "example-wallet", "permission-change", "outgoing"],
  incident: ["success", "failed", "pending", "metadata-unavailable", "wallet-absent", "delegate-used", "permission-change", "transfers"],
} as const;
export type Signal = (typeof signals)[Agent][number];
export interface AgentRequest { agent: Agent; focus: Focus; available: Check[]; signals: Signal[] }
export interface Brief { findings: Finding[]; signals: Signal[]; next: string }
export interface AgentPlan { source: "local" | "venice"; order: Check[] }

export function parseAgentRequest(raw: unknown): AgentRequest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  if (Object.keys(input).some(k => !["agent", "focus", "available", "signals"].includes(k))) return null;
  const { agent, focus, available, signals: flags } = input;
  if (agent !== "claim" && agent !== "incident") return null;
  if (focus !== "overview" && focus !== "assets" && focus !== "permissions") return null;
  const allowed: readonly string[] = checks[agent];
  if (!Array.isArray(available) || !available.includes("coverage") || available.length > allowed.length ||
      !available.every(key => typeof key === "string" && allowed.includes(key)) || new Set(available).size !== available.length) return null;
  const allowedSignals: readonly string[] = signals[agent];
  if (!Array.isArray(flags) || !flags.length || flags.length > allowedSignals.length ||
      !flags.every(key => typeof key === "string" && allowedSignals.includes(key)) || new Set(flags).size !== flags.length) return null;
  return { agent, focus, available: [...available].sort(), signals: [...flags].sort() };
}

export function localPlan({ focus, available }: AgentRequest): AgentPlan {
  const priorities: Record<Focus, Check[]> = {
    overview: ["coverage", "site", "request", "permission", "movement", "perspective", "authority", "fee"],
    assets: ["movement", "fee", "perspective", "coverage", "request"],
    permissions: ["permission", "authority", "request", "coverage", "perspective"],
  };
  return { source: "local", order: priorities[focus].filter(key => available.includes(key)) };
}
