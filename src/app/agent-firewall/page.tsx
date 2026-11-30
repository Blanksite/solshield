import type { Metadata } from "next";
import AgentFirewallPanel from "@/components/agent-firewall/AgentFirewallPanel";

export const metadata: Metadata = {
  title: "SolShield MCP | Pre-Sign Security for AI Trading Agents",
  description:
    "Inspect contracts, dApp domains, and untrusted metadata before an AI trading agent signs. Try the live simulator and explore six read-only MCP tools.",
};

export default function AgentFirewallPage() {
  return <AgentFirewallPanel />;
}
