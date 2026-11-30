import { displayUnits } from "./airdrop-effects";
import preWithdrawal from "./incident-cases/mamahramonu-pre-withdrawal-receipts.json";
import recorded from "./incident-cases/mamahramonu-receipts.json";
import type { IncidentReport } from "./wallet-incident";

// Match chain and contract, since symbols alone do not identify a token.
const tokens: Record<string, { symbol: string; decimals: number }> = {
  "bsc:0x55d398326f99059ff775485246999027b3197955": { symbol: "USDT", decimals: 18 },
  "bsc:0x9b8e987e6fec8cf1380c4dca7071e2c7853aeea1": { symbol: "FXIon", decimals: 18 },
  "base:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": { symbol: "USDC", decimals: 6 },
};

function tokenUnits(receipt: IncidentReport): IncidentReport {
  return {
    ...receipt,
    transfers: receipt.transfers.map(transfer => {
      const token = transfer.mint && tokens[receipt.network + ":" + transfer.mint];
      return token && transfer.unit === "base units" && transfer.amount !== null
        ? { ...transfer, amount: displayUnits(BigInt(transfer.amount), token.decimals), unit: token.symbol }
        : transfer;
    }),
  };
}

const receipts = (recorded as IncidentReport[]).map(tokenUnits);
const [july, withdrawal, usdt, fxion] = receipts;
// This four-receipt edition is already shared publicly under a content-addressed ID.
export const mamahramonuOriginalCase = {
  title: "MamahRamonu’s PancakeSwap withdrawal",
  receipts,
  featuredReceipt: { network: withdrawal.network, signature: withdrawal.signature },
  findings: [
    { network: july.network, signature: july.signature,
      text: "On July 31, an EIP-7702 authorization set the wallet’s delegate to 0xe40ccb2d94975c51bff0c004efdfd9b3a5796fa4. The November transfers used legacy transactions. These receipts do not establish who authorized them or whether the July delegation caused the incident." },
    { network: withdrawal.network, signature: withdrawal.signature,
      text: "On November 28, PancakeSwap position #7844243 was fully withdrawn. The pool paid 10,102.924830 USDT and 19.716853 FXIon to MamahRamonu’s wallet. These amounts are rounded here. The transfer rows show the exact values." },
    { network: usdt.network, signature: usdt.signature,
      text: "40 seconds later, the wallet sent 10,102.924831221830083803 USDT to 0xecbe1fbe570291af2c5ecdc0f7ba4d5e02624ece." },
    { network: fxion.network, signature: fxion.signature,
      text: "78 seconds after the withdrawal, 19.734119255412757089 FXIon went to the same recipient. Both outgoing amounts slightly exceeded the amounts withdrawn. This snapshot follows the BNB Smart Chain transfers through that first recipient." },
  ],
};

export interface IncidentCaseValuation {
  estimatedUsd: string;
  stablecoinUsd: string;
  fxionUsd: string;
  fxionUnitUsd: string;
  sourceUrl: string;
  recipient: string;
  transferCount: number;
  scope: string;
}

export const mamahramonuSourceUrl = "https://x.com/MamahRamonu/status/2126625492183007344";
export const mamahramonuValuation: IncidentCaseValuation = {
  estimatedUsd: "22,436",
  stablecoinUsd: "21,799.50",
  fxionUsd: "636.51",
  fxionUnitUsd: "32.25443",
  sourceUrl: "https://bsctrace.com/tx/0xeafc25e3e3251aee68b17062437cf62781cb4ac62a6c9ff58e4697320a2411b0",
  recipient: "0xecbe1fbe570291af2c5ecdc0f7ba4d5e02624ece",
  transferCount: 4,
  scope: "Four direct token transfers to the same address. The estimate assumes USDC and USDT at $1 and uses the FXIon pool price before withdrawal. It excludes gas fees and native-token transfers.",
};

const [baseUsdc, earlierUsdt] = (preWithdrawal as IncidentReport[]).map(tokenUnits);
export const mamahramonuCase = {
  title: "MamahRamonu’s token transfers on Base and BNB Chain",
  receipts: [july, baseUsdc, earlierUsdt, withdrawal, usdt, fxion],
  featuredReceipt: { network: baseUsdc.network, signature: baseUsdc.signature },
  findings: [
    mamahramonuOriginalCase.findings[0],
    { network: baseUsdc.network, signature: baseUsdc.signature,
      text: "At 10:18:25 UTC on November 28, MamahRamonu’s wallet sent 9,805.455106 USDC on Base to 0xecbe1fbe570291af2c5ecdc0f7ba4d5e02624ece, 54 seconds before the PancakeSwap withdrawal." },
    { network: earlierUsdt.network, signature: earlierUsdt.signature,
      text: "At 10:18:51 UTC, the wallet sent 1,891.124065650665525552 USDT on BNB Chain to the same address. This transfer also preceded the withdrawal." },
    { network: withdrawal.network, signature: withdrawal.signature,
      text: "At 10:19:19 UTC, PancakeSwap position #7844243 paid 10,102.924830221830083803 USDT and 19.716852836423863289 FXIon back to MamahRamonu’s wallet. This incoming payment is excluded from the outgoing total." },
    { network: usdt.network, signature: usdt.signature,
      text: "At 10:19:59 UTC, 40 seconds after the withdrawal, the wallet sent 10,102.924831221830083803 USDT to the same recipient. Across Base and BNB Chain, the three stablecoin transfers total about $21,799.50 at $1 per token." },
    { network: fxion.network, signature: fxion.signature,
      text: "At 10:20:37 UTC, the wallet sent 19.734119255412757089 FXIon to the same address. At the pool’s pre-withdrawal price of approximately 32.25443 USDT per FXIon this was worth about $636.51. Together the four token transfers account for approximately $22,436, consistent with MamahRamonu’s rounded $22k claim." },
  ],
  sourcePost: mamahramonuSourceUrl,
  valuation: mamahramonuValuation,
};
