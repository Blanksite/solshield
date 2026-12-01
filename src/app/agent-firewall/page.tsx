import type { Metadata } from "next";
import AgentFirewallPanel from "@/components/agent-firewall/AgentFirewallPanel";

export const metadata: Metadata = {
  title: "SolShield MCP | Pre-Sign Security for AI Trading Agents",
  description:
    "Inspect contracts, dApp domains, Lean 4 sBPF shadow simulations, EIP-7702/Relay/TRON drain autopsies, and untrusted metadata before an AI trading agent signs. 11 read-only MCP tools over Streamable HTTP.",
};

export default function AgentFirewallPage() {
  return <AgentFirewallPanel />;
}
