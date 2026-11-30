import {
  inspectEvmRpcRequest, isValidEvmAddress, normalizeEvmAddress, PERMIT2_SINGLETON,
} from "./browser-parser.js";

const unknown = "Couldn't decode this request.";
const limit = 128 * 1024;
export const maxInputBytes = limit;
const maxCalls = 32;
const maxUint256 = (1n << 256n) - 1n;
const maxUint160 = (1n << 160n) - 1n;
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const onlyKeys = (value, keys) => object(value) && Object.keys(value).every(key => keys.includes(key));
const has = (value, key) => Object.hasOwn(value, key);

function requireValue(condition, reason) {
  if (!condition) throw new Error(reason);
}

function address(value) {
  requireValue(typeof value === "string" && value.trim() === value && isValidEvmAddress(value), "Invalid or missing EVM address.");
  return normalizeEvmAddress(value);
}

function uint(value, bits = 256) {
  if (typeof value === "number") {
    requireValue(Number.isSafeInteger(value) && value >= 0, "Supply large integers as quoted decimal or hex strings.");
  } else {
    requireValue(typeof value === "string" && /^(?:[0-9]{1,78}|0x[0-9a-fA-F]{1,64})$/.test(value), "Expected an unsigned integer.");
  }
  const number = BigInt(value);
  requireValue(number < (1n << BigInt(bits)), "Integer exceeds the declared field width.");
  return number.toString();
}

function decodeCall(tx) {
  const keys = ["to", "from", "data", "input", "value", "chainId", "gas", "gasPrice", "maxFeePerGas", "maxPriorityFeePerGas", "nonce", "type"];
  requireValue(onlyKeys(tx, keys), "Unsupported transaction fields.");
  if (has(tx, "type")) requireValue(["0", "1", "2"].includes(uint(tx.type)), "Unsupported transaction type.");
  const contract = address(tx.to);
  const owner = has(tx, "from") ? address(tx.from) : null;
  const data = tx.data ?? tx.input;
  requireValue(typeof data === "string" && /^0x[0-9a-fA-F]{136}$/.test(data), "Expected one standard approval call with two ABI words.");
  if (has(tx, "input") && has(tx, "data")) requireValue(typeof tx.input === "string" && tx.input.toLowerCase() === data.toLowerCase(), "Conflicting calldata fields.");
  const selector = data.slice(2, 10).toLowerCase();
  requireValue(["a22cb465", "095ea7b3", "39509351"].includes(selector), "Unsupported function selector.");
  requireValue(/^0{24}/.test(data.slice(10)), "Invalid ABI address padding.");
  const scalar = BigInt("0x" + data.slice(74));
  if (selector === "a22cb465") requireValue(scalar === 0n || scalar === 1n, "Invalid ABI boolean.");
  const inspection = inspectEvmRpcRequest({ method: "eth_sendTransaction", transactions: [{ to: contract, data }] });
  const call = inspection.decodedCalls[0];
  const base = { contract, owner, permissionRecipient: call.spender, attachedNativeWei: uint(has(tx, "value") ? tx.value : 0) };
  if (base.attachedNativeWei !== "0") {
    base.attachedValueNotice = "This request also attaches native currency to the contract call. Inspect the exact amount in wei before signing.";
  }
  if (has(tx, "chainId")) base.chainId = uint(tx.chainId);
  if (selector === "a22cb465") {
    return { ...base, action: call.isUnlimited ? "grant-collection-access" : "revoke-collection-access",
      scope: "all-owner-assets-in-this-collection",
      explanation: call.isUnlimited
        ? "Requests permission for the operator to transfer any of the owner's assets in this NFT collection, including ones acquired later."
        : "Requests removal of this operator's collection-wide transfer permission. Other permissions may still exist." };
  }
  if (selector === "095ea7b3") {
    const allowance = scalar === 0n ? "On ERC-20 this clears the spender's allowance." :
      scalar === maxUint256 ? "On ERC-20 this requests the maximum possible allowance." :
        "On ERC-20 the value is the new allowance in raw token units.";
    return { ...base, action: "approve", amountOrTokenId: scalar.toString(),
      explanation: allowance + " On ERC-721 the same value is the ID of one NFT. Contract type is unverified offline." };
  }
  return { ...base, action: "increase-allowance", amountRaw: scalar.toString(),
    explanation: "Requests an increase to the recipient's token allowance by this many raw units. The resulting total depends on the existing allowance." };
}

const layouts = {
  Permit: ["owner:address", "spender:address", "value:uint256", "nonce:uint256", "deadline:uint256"],
  PermitDetails: ["token:address", "amount:uint160", "expiration:uint48", "nonce:uint48"],
  PermitSingle: ["details:PermitDetails", "spender:address", "sigDeadline:uint256"],
  PermitBatch: ["details:PermitDetails[]", "spender:address", "sigDeadline:uint256"],
};
const domainLayout = ["name:string", "version:string", "chainId:uint256", "verifyingContract:address", "salt:bytes32"];

function matchesLayout(fields, expected) {
  return Array.isArray(fields) && fields.length === expected.length && fields.every((field, index) =>
    onlyKeys(field, ["name", "type"]) && field.name === expected[index].split(":")[0] && field.type === expected[index].split(":")[1]);
}

function decodeTyped(typed, signer) {
  requireValue(onlyKeys(typed, ["domain", "message", "types", "primaryType"]), "Expected a complete EIP-712 document.");
  const { primaryType, domain, message, types } = typed;
  requireValue(["Permit", "PermitSingle", "PermitBatch"].includes(primaryType) && object(message) && object(domain) && object(types), "Unsupported typed-data format.");
  const permit2 = primaryType !== "Permit";
  const names = ["EIP712Domain", primaryType, ...(permit2 ? ["PermitDetails"] : [])];
  requireValue(onlyKeys(types, names) && names.slice(1).every(n => matchesLayout(types[n], layouts[n])), "Typed fields do not match the standard permit schema.");
  requireValue(onlyKeys(message, layouts[primaryType].map(f => f.split(":")[0])), "Unexpected permit fields.");
  const signedDomain = domainLayout.filter(f => has(domain, f.split(":")[0]));
  requireValue(Object.keys(domain).length === signedDomain.length && matchesLayout(types.EIP712Domain, signedDomain), "Invalid typed-data domain.");
  for (const key of ["name", "version"]) if (has(domain, key)) requireValue(typeof domain[key] === "string", "Invalid typed-data domain.");
  if (has(domain, "salt")) requireValue(typeof domain.salt === "string" && /^0x[0-9a-fA-F]{64}$/.test(domain.salt), "Invalid domain salt.");
  const contract = address(domain.verifyingContract);
  const chainId = uint(domain.chainId);
  const spender = address(message.spender);
  requireValue(permit2 === (contract === PERMIT2_SINGLETON.toLowerCase()), "Unexpected verifying contract for this permit format.");
  const base = { contract, chainId, permissionRecipient: spender, signer, effect: "signature-can-be-submitted-later" };
  if (!permit2) {
    const amountRaw = uint(message.value);
    return { ...base, action: "eip2612-permit", owner: address(message.owner), nonce: uint(message.nonce), amountRaw,
      maximumAllowance: amountRaw === maxUint256.toString(), signatureDeadline: uint(message.deadline),
      explanation: "A valid signature can set this spender's allowance when submitted to the token contract. The signature deadline limits submission; it does not expire an allowance already set." };
  }
  const details = primaryType === "PermitBatch" ? message.details : [message.details];
  requireValue(Array.isArray(details) && details.length > 0 && details.length <= maxCalls, "Expected 1 to 32 Permit2 allowances.");
  const allowances = details.map(detail => {
    requireValue(onlyKeys(detail, ["token", "amount", "expiration", "nonce"]), "Unexpected Permit2 allowance fields.");
    const amountRaw = uint(detail.amount, 160);
    return { token: address(detail.token), amountRaw, maximumAllowance: amountRaw === maxUint160.toString(),
      allowanceExpiration: uint(detail.expiration, 48), nonce: uint(detail.nonce, 48) };
  });
  return { ...base, action: primaryType, allowances, signatureDeadline: uint(message.sigDeadline),
    explanation: "The signature can authorize spending through Permit2. Each entry has its own amount and expiry, separate from the deadline for submitting the signature." };
}

// Only interpret recognized request shapes. No network, signing, or execution.
export function explainSigningRequest(input) {
  try {
    if (typeof input === "string") {
      requireValue(Buffer.byteLength(input) <= limit, "Request exceeds 128 KiB.");
      if (/^0x(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/.test(input.trim())) {
        throw new Error("An address or transaction hash alone is insufficient. Paste the unsigned wallet request.");
      }
      input = JSON.parse(input);
    }
    requireValue(object(input) && Buffer.byteLength(JSON.stringify(input)) <= limit, "Expected a wallet request up to 128 KiB.");
    let permissions;
    let method;
    if (has(input, "method")) {
      requireValue(onlyKeys(input, ["method", "params", "id", "jsonrpc"]) && Array.isArray(input.params), "Expected a JSON-RPC method and positional params.");
      method = input.method;
      const params = input.params;
      if (method === "eth_sendTransaction" && params.length === 1) {
        permissions = [decodeCall(params[0])];
      } else if (method === "wallet_sendCalls" && params.length === 1) {
        const batch = params[0];
        requireValue(onlyKeys(batch, ["version", "chainId", "from", "calls", "atomicRequired", "id"]) &&
          ["1.0", "2.0.0"].includes(batch.version), "Unsupported wallet batch format or capabilities.");
        requireValue(Array.isArray(batch.calls) && batch.calls.length > 0 && batch.calls.length <= maxCalls, "Expected 1 to 32 calls.");
        const chainId = uint(batch.chainId);
        const from = has(batch, "from") ? address(batch.from) : undefined;
        permissions = batch.calls.map(call => {
          requireValue(onlyKeys(call, ["to", "data", "value"]), "Unsupported batch call fields.");
          return decodeCall({ ...call, chainId, ...(from && { from }) });
        });
      } else if (method === "eth_signTypedData_v4" && params.length === 2) {
        const signer = address(params[0]);
        const typed = typeof params[1] === "string" ? JSON.parse(params[1]) : params[1];
        permissions = [decodeTyped(typed, signer)];
      } else {
        throw new Error("Unsupported wallet method or parameter count.");
      }
    } else if (has(input, "primaryType")) {
      method = "eth_signTypedData_v4";
      permissions = [decodeTyped(input, null)];
    } else {
      method = "eth_sendTransaction";
      permissions = [decodeCall(input)];
    }
    return { status: "decoded", method, permissions,
      scope: "Requested permissions assuming standard contract behavior. Contract code, current permissions and execution outcomes are unverified offline." };
  } catch (error) {
    // JSON parser errors may include excerpts of the pasted input.
    const reason = error instanceof SyntaxError ? "Paste valid unsigned request JSON." :
      error instanceof TypeError || error instanceof RangeError ? "Invalid input shape." : error.message;
    return { status: "unknown", summary: unknown, reason };
  }
}

export function approvalDemo() {
  const operator = "2222222222222222222222222222222222222222";
  return ["1", "0"].map(bit => explainSigningRequest({
    to: "0x1111111111111111111111111111111111111111",
    data: "0xa22cb465" + operator.padStart(64, "0") + bit.padStart(64, "0"),
  }));
}
