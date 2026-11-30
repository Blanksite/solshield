import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { mamahramonuCase, mamahramonuOriginalCase } from "../src/lib/incident-mamahramonu";

const sender = "0x897d7bccff0b76ab58087b53d44d070fad4eedd0";
const recipient = "0xecbe1fbe570291af2c5ecdc0f7ba4d5e02624ece";

describe("MamahRamonu case", () => {
  it("preserves the original BNB-only snapshot byte for byte", () => {
    const digest = createHash("sha256").update("incident-report:v1\0").update(JSON.stringify(mamahramonuOriginalCase)).digest("hex");
    expect("wi_" + digest.slice(0, 32)).toBe("wi_19b60a4ee7676e7aa593dd9606b3d09d");
  });

  it("orders the delegation, two earlier transfers, withdrawal and two later transfers by block time", () => {
    const { receipts, findings } = mamahramonuCase;
    expect(receipts).toHaveLength(6);
    expect(new Set(receipts.map(r => r.signature)).size).toBe(6);
    expect(receipts.map(r => r.network)).toEqual(["bsc", "base", "bsc", "bsc", "bsc", "bsc"]);
    expect(receipts.map(r => r.status)).toEqual(Array(6).fill("success"));
    expect(receipts.every(r => r.walletObserved && r.wallet === sender)).toBe(true);
    expect(receipts.every((r, i) => i === 0 || r.time! > receipts[i - 1].time!)).toBe(true);
    expect(receipts[1].slot).toBe(63353647);
    expect(receipts[2].slot).toBe(136213265);
    expect(receipts.slice(1).map(r => r.time! - receipts[3].time!)).toEqual([-54, -28, 0, 40, 78]);
    expect(findings.map(f => [f.network, f.signature])).toEqual(receipts.map(r => [r.network, r.signature]));
    expect(mamahramonuCase.sourcePost).toBe("https://x.com/MamahRamonu/status/2126625492183007344");
  });

  it("counts only direct outflows and reproduces the incident-time dollar estimate", () => {
    const { receipts, valuation } = mamahramonuCase;
    const outflows = receipts.flatMap(r => r.transfers.filter(t => t.source === sender && t.destination === recipient));
    expect(valuation.recipient).toBe(recipient);
    expect(valuation.transferCount).toBe(outflows.length);
    expect(outflows.map(t => [t.unit, t.amount])).toEqual([
      ["USDC", "9805.455106"],
      ["USDT", "1891.124065650665525552"],
      ["USDT", "10102.924831221830083803"],
      ["FXIon", "19.734119255412757089"],
    ]);
    // Both pool tokens use 18 decimals. USDT = token0, FXIon = token1.
    // The Swap log emitted this sqrtPriceX96 at BSC block 136213205.
    const sqrtPriceX96 = 13950343687391212266602983293n;
    const quote = Number(2n ** 192n) / Number(sqrtPriceX96 ** 2n);
    const stable = outflows.slice(0, 3).reduce((sum, t) => sum + Number(t.amount), 0);
    const fxion = quote * Number(outflows[3].amount);
    expect(valuation.sourceUrl).toBe("https://bsctrace.com/tx/0xeafc25e3e3251aee68b17062437cf62781cb4ac62a6c9ff58e4697320a2411b0");
    expect(valuation.fxionUnitUsd).toBe(quote.toFixed(5));
    expect(valuation.fxionUsd).toBe(fxion.toFixed(2));
    expect(valuation.stablecoinUsd).toBe(stable.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    expect(valuation.estimatedUsd).toBe(Math.round(stable + fxion).toLocaleString("en-US"));
  });
});
