import type { BuildCheckReport } from "./types";

export function identifyReportToken(report: BuildCheckReport) {
  const { chain } = report;
  if (report.shareable === false || !chain?.tokenReport) return null;
  const address = chain.mintAddress;
  const tokenReportAddress = chain.tokenReport.mintAddress;
  if (typeof address !== "string" || typeof tokenReportAddress !== "string") return null;
  if (/^0x[0-9a-f]{40}$/i.test(address)) {
    const chainId = chain.evmSecurity?.chainId;
    if (!chainId || !Number.isSafeInteger(chainId) || chainId < 1 ||
        address.toLowerCase() !== tokenReportAddress.toLowerCase()) return null;
    return { network: "eip155:" + chainId, address: address.toLowerCase(),
      networkLabel: chain.networkName || "Chain " + chainId };
  }
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address) || tokenReportAddress !== address ||
      !/^solana mainnet(?:-beta)?$/i.test(chain.networkName ?? "")) return null;
  return { network: "solana:mainnet", address, networkLabel: "Solana Mainnet" };
}
