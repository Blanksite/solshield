import FundFlow from "./FundFlow";
import sample from "./flow-example.json";
import type { FlowEvent } from "@/lib/incident-flow-graph";

const events: FlowEvent[] = sample.events.map(e => ({
  ...e, transfer: { ...e.transfer, asset: "token", authorityType: "unknown" },
}));
const root = events.find(e => e.signature === sample.signature)!;
const report = {
  network: "solana" as const, networkLabel: "Solana mainnet", explorerBase: "https://explorer.solana.com",
  nativeSymbol: "SOL", wallet: null, signature: root.signature, slot: root.slot, time: root.time,
};

export default function ExampleFundFlow() {
  return <FundFlow report={report} transfers={[]} example={events} />;
}
