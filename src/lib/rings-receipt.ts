import { decodeFinalizedReceipt, MAINNET_GENESIS, type Lookup } from "./rings-receipt-decode";
export { decodeFinalizedReceipt, type RingReceipt } from "./rings-receipt-decode";

let checkedEndpoint: string | undefined;

async function rpc(method: string, params: unknown[], endpoint: string) {
  const response = await fetch(endpoint, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(7000),
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!response.ok) throw new Error("Mainnet RPC unavailable.");
  const body = await response.json();
  if (body?.jsonrpc !== "2.0" || body.id !== 1 || (!body.error && !("result" in body))) throw new Error("Invalid RPC response.");
  return body;
}

export async function finalizedMainnetRpc(method: string, params: unknown[]) {
  const endpoint = process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
  if (checkedEndpoint !== endpoint) {
    const network = await rpc("getGenesisHash", [], endpoint);
    if (network.result !== MAINNET_GENESIS) throw new Error("Mainnet RPC could not be verified.");
    checkedEndpoint = endpoint;
  }
  return rpc(method, params, endpoint);
}

export async function fetchFinalizedWire(signature: string) {
  return finalizedMainnetRpc("getTransaction", [signature, {
    encoding: "base64", commitment: "finalized", maxSupportedTransactionVersion: 1,
  }]);
}

export async function lookupRingReceipt(signature: string): Promise<Lookup> {
  const response = await fetchFinalizedWire(signature);
  if (response.error?.code === -32015) return { status: 422, error: "This transaction version is not supported by Privacy Check." };
  if (response.error) throw new Error("Unable to read mainnet history.");
  return decodeFinalizedReceipt(signature, response.result);
}
