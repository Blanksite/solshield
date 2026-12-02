import { describe, it, expect, vi } from "vitest";
import {
  Keypair,
  SystemProgram,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";
import {
  createFrozenEthereumProxy,
  createFrozenProviderProxy,
  wrapEthereumProvider,
  wrapLegacyProvider,
  wrapWalletStandardWallet,
} from "../extension/src/provider-wrapper";
import {
  ApprovalReceipts,
  approvalFingerprint,
  generateHexSecret,
  importApprovalMacKey,
  signApprovalReceipt,
  verifyApprovalReceipt,
} from "../extension/src/approval-receipts";

function makeSampleTx() {
  const payer = Keypair.generate().publicKey;
  const to = Keypair.generate().publicKey;
  const blockhash = Keypair.generate().publicKey.toBase58();
  const tx = new Transaction({ feePayer: payer, recentBlockhash: blockhash }).add(
    SystemProgram.transfer({ fromPubkey: payer, toPubkey: to, lamports: 1000 })
  );
  return { payer, to, blockhash, tx };
}

describe("M0 Legacy & Wallet Standard Provider Interception", () => {
  it("uses one RPC envelope snapshot for the read-only, signing and callback APIs", async () => {
    const observed: unknown[] = [];
    const provider = {
      async request(input: { method: string; params?: unknown }) { observed.push(input); return input.method; },
      sendAsync(input: { method: string; id: number }, callback: (err: unknown, result?: unknown) => void) {
        observed.push(input); callback(null, input.id);
      },
    };
    const reviews = vi.fn(async () => ({ allow: true }));
    wrapEthereumProvider(provider, "Fixture", { interceptRequest: reviews });
    const data = { method: "personal_sign", params: ["hello"] };
    const result = provider.request(data);
    data.params[0] = "next request";
    expect(await result).toBe("personal_sign");
    await provider.request({ method: "eth_chainId" });
    const callbackResult = await new Promise((resolve, reject) => {
      provider.sendAsync({ method: "eth_requestAccounts", id: 4 }, (err, reply) => err ? reject(err) : resolve(reply));
    });
    expect(callbackResult).toBe(4);
    expect(observed).toEqual([{ method: "personal_sign", params: ["hello"] }, { method: "eth_chainId" }, { method: "eth_requestAccounts", id: 4 }]);
    expect(reviews).toHaveBeenCalledTimes(2);
  });

  it("exposes the reviewed methods consistently through frozen provider reflection", () => {
    const hooks = { interceptRequest: async () => ({ allow: true }) };
    const solana = createFrozenProviderProxy(Object.freeze({ signMessage: async () => "message" }), "Solana", hooks);
    const evm = createFrozenEthereumProxy(Object.freeze({ get request() { return async () => "rpc"; } }), "EVM", hooks);
    expect(Object.getOwnPropertyDescriptor(solana, "signMessage")?.value).toBe(solana.signMessage);
    expect(Object.getOwnPropertyDescriptor(evm, "request")?.get?.()).toBe(evm.request);
  });

  it("preserves synchronous legacy EVM reads and routes legacy signing through review", async () => {
    const provider = { send(method: string | { method: string }, _params?: unknown) {
      return typeof method === "string" ? method : method.method;
    } };
    const hooks = { interceptRequest: vi.fn(async () => ({ allow: true })) };
    wrapEthereumProvider(provider, "Fixture", hooks);
    expect(provider.send({ method: "eth_chainId" })).toBe("eth_chainId");
    expect(await provider.send("personal_sign", ["hello"])).toBe("personal_sign");
    expect(hooks.interceptRequest).toHaveBeenCalledTimes(1);
  });

  it("reviews every supplied sign-in field and preserves the full RPC message past its preview", async () => {
    const inputs: Array<{ signInInput?: unknown; signMessageBytesBase64?: string }> = [];
    const provider = { async request(input: { method: string; params: unknown }) { return input.params; } };
    wrapLegacyProvider(provider, "Fixture", { interceptRequest: async (input) => {
      inputs.push(input); return { allow: true };
    } });
    const signIn = { address: "demo-address", domain: "example.org", version: "1", chainId: "solana:devnet",
      nonce: "demo1234", statement: "Sign in", uri: "https://example.org", issuedAt: "2026-01-01T10:00:00Z",
      notBefore: "2026-01-01T10:01:00Z", expirationTime: "2026-01-01T11:00:00Z", requestId: "demo",
      resources: ["https://example.org/account"] };
    const signing = provider.request({ method: "signIn", params: signIn });
    const captured = structuredClone(signIn);
    signIn.resources[0] = "https://example.org/next";
    expect(await signing).toEqual(captured);
    expect(inputs[0].signInInput).toEqual(captured);
    const message = "message ".repeat(64) + "final";
    await provider.request({ method: "signMessage", params: { message } });
    expect(Buffer.from(inputs[1].signMessageBytesBase64!, "base64").toString("utf8")).toBe(message);
    await expect(provider.request({ method: "signIn", params: { extra: "unrecognized" } })).rejects.toMatchObject({ code: 4001 });
  });

  it("passes independent legacy and versioned Solana transactions with the reviewed wire bytes", async () => {
    const { payer, to, blockhash, tx } = makeSampleTx();
    const v0 = new VersionedTransaction(new TransactionMessage({
      payerKey: payer, recentBlockhash: blockhash,
      instructions: [SystemProgram.transfer({ fromPubkey: payer, toPubkey: to, lamports: 2500 })],
    }).compileToV0Message());
    const wallet = { async signAllTransactions(batch: Array<Transaction | VersionedTransaction>) { return batch; } };
    wrapLegacyProvider(wallet, "Fixture", { interceptRequest: async () => ({ allow: true }) });
    const reviewed = Buffer.from(v0.serialize());
    const pending = wallet.signAllTransactions([tx, v0]);
    v0.message.recentBlockhash = Keypair.generate().publicKey.toBase58();
    const result = await pending;
    expect(result[0]).toBeInstanceOf(Transaction);
    expect(result[0]).not.toBe(tx);
    expect(result[1]).toBeInstanceOf(VersionedTransaction);
    expect(Buffer.from(result[1].serialize())).toEqual(reviewed);
  });

  it("keeps Wallet Standard messages and sign-ins individually reviewable", async () => {
    const message = { message: new Uint8Array([65]) };
    const signMessage = vi.fn(async (...inputs: typeof message[]) => inputs[0].message[0]);
    const signIn = vi.fn(async (..._inputs: { domain: string }[]) => "signed");
    const features = { "solana:signMessage": { signMessage }, "solana:signIn": { signIn } };
    const hooks = { interceptRequest: vi.fn(async () => ({ allow: true })) };
    wrapWalletStandardWallet({ features }, hooks);
    const one = features["solana:signMessage"].signMessage(message);
    message.message[0] = 66;
    expect(await one).toBe(65);
    const domain = { domain: "example.org" };
    await expect(features["solana:signMessage"].signMessage(message, message)).rejects.toMatchObject({ code: 4001 });
    await expect(features["solana:signIn"].signIn(domain, domain)).rejects.toMatchObject({ code: 4001 });
    expect(await features["solana:signIn"].signIn(domain)).toBe("signed");
    expect(hooks.interceptRequest).toHaveBeenCalledTimes(2);
  });

  it("issues one short-lived receipt for the reviewed data in the calling document", async () => {
    const payload = { requestId: "sample", walletName: "Fixture", walletMethod: "signMessage" as const,
      originUrl: "https://example.org/", hostname: "example.org", signMessageBytesBase64: "QQ==" };
    const receipt = await approvalFingerprint(payload);
    expect(receipt).not.toBe(await approvalFingerprint({ ...payload, signMessageBytesBase64: "Qg==" }));
    const approvals = new ApprovalReceipts();
    approvals.issue("doc1", "sample", receipt);
    expect(approvals.consume("doc2", "sample", receipt)).toBe(false);
    expect(approvals.consume("doc1", "sample", receipt)).toBe(true);
    expect(approvals.consume("doc1", "sample", receipt)).toBe(false);
    vi.useFakeTimers();
    try {
      approvals.issue("doc3", "sample", receipt);
      vi.advanceTimersByTime(15_001);
      expect(approvals.consume("doc3", "sample", receipt)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("verifies per-document HMAC-SHA256 approval receipts and rejects tampering or cross-document replay", async () => {
    const payload = {
      requestId: "11111111-2222-4333-8444-555555555555",
      walletName: "Phantom",
      walletMethod: "signTransaction" as const,
      originUrl: "https://jup.ag/",
      hostname: "jup.ag",
      base64Transactions: ["AQAB"],
    };
    const fp = await approvalFingerprint(payload);
    const secretA = generateHexSecret(32);
    const secretB = generateHexSecret(32);
    expect(secretA).toMatch(/^[a-f0-9]{64}$/);
    expect(secretA).not.toBe(secretB);

    const signKeyA = await importApprovalMacKey(secretA, "sign");
    const verifyKeyA = await importApprovalMacKey(secretA, "verify");
    const verifyKeyB = await importApprovalMacKey(secretB, "verify");

    const mac = await signApprovalReceipt(signKeyA, "doc-A", payload.requestId, fp);
    expect(mac).toMatch(/^[a-f0-9]{64}$/);

    // Valid receipt verifies
    expect(await verifyApprovalReceipt(verifyKeyA, mac, "doc-A", payload.requestId, fp)).toBe(true);
    // Cross-document replay fails
    expect(await verifyApprovalReceipt(verifyKeyA, mac, "doc-B", payload.requestId, fp)).toBe(false);
    // Different requestId fails
    expect(await verifyApprovalReceipt(verifyKeyA, mac, "doc-A", "other-req", fp)).toBe(false);
    // Tampered transaction fingerprint fails
    const otherFp = await approvalFingerprint({ ...payload, base64Transactions: ["AQAC"] });
    expect(await verifyApprovalReceipt(verifyKeyA, mac, "doc-A", payload.requestId, otherFp)).toBe(false);
    // Wrong key fails
    expect(await verifyApprovalReceipt(verifyKeyB, mac, "doc-A", payload.requestId, fp)).toBe(false);
    // Malformed MAC fails closed
    expect(await verifyApprovalReceipt(verifyKeyA, "not-hex", "doc-A", payload.requestId, fp)).toBe(false);
  });

  it("intercepts legacy provider methods without mutating transaction and preserves this binding", async () => {
    const { tx } = makeSampleTx();
    const internalToken = "phantom-internal-ok";
    const mockProvider = {
      secretState: internalToken,
      async signTransaction(passedTx: Transaction) {
        expect(this.secretState).toBe(internalToken);
        return passedTx;
      },
      async signAndSendTransaction(_passedTx: Transaction) {
        return { signature: "5abc" };
      },
      async signAllTransactions(txs: Transaction[]) {
        return txs;
      },
      async signMessage(bytes: Uint8Array) {
        return { signature: bytes };
      },
    };

    const interceptSpy = vi.fn(
      async (_req: { base64Transactions?: string[] }) => ({ allow: true })
    );
    const res = wrapLegacyProvider(mockProvider, "Phantom", {
      interceptRequest: interceptSpy,
    });

    expect(res.status).toBe("WRAPPED");
    expect(res.wrappedMethods).toContain("signTransaction");

    // Idempotent second wrap
    const second = wrapLegacyProvider(mockProvider, "Phantom", {
      interceptRequest: interceptSpy,
    });
    expect(second.status).toBe("ALREADY_WRAPPED");

    const sigCountBefore = tx.signatures.length;
    const out = await mockProvider.signTransaction(tx);
    expect(out).toBeInstanceOf(Transaction);
    expect(out).not.toBe(tx);
    expect(tx.signatures.length).toBe(sigCountBefore);
    expect(out.serializeMessage()).toEqual(tx.serializeMessage());
    expect(interceptSpy).toHaveBeenCalledTimes(1);
    const firstArg = interceptSpy.mock.calls[0]?.[0];
    expect(firstArg?.base64Transactions).toHaveLength(1);
  });

  it("throws EIP-1193 code 4001 when user rejects a transaction on legacy or Wallet Standard", async () => {
    const { payer, to, blockhash } = makeSampleTx();
    const msg = new TransactionMessage({
      payerKey: payer,
      recentBlockhash: blockhash,
      instructions: [
        SystemProgram.transfer({ fromPubkey: payer, toPubkey: to, lamports: 5000 }),
      ],
    }).compileToV0Message();
    const v0 = new VersionedTransaction(msg);
    const v0Bytes = v0.serialize();

    const stdWallet = {
      name: "Backpack",
      features: {
        "solana:signAndSendTransaction": {
          version: "1.0.0",
          async signAndSendTransaction(...inputs: Array<{ transaction: Uint8Array }>) {
            return inputs.map(() => ({ signature: new Uint8Array(64) }));
          },
        },
        "solana:signMessage": {
          version: "1.0.0",
          async signMessage(...inputs: Array<{ message: Uint8Array }>) {
            return inputs.map((i) => ({ signature: i.message }));
          },
        },
      },
    };

    const wrapRes = wrapWalletStandardWallet(stdWallet, {
      interceptRequest: async () => ({
        allow: false,
        reason: "Blocked SetAuthority drainer",
      }),
    });

    expect(wrapRes.status).toBe("WRAPPED");

    await expect(
      stdWallet.features["solana:signAndSendTransaction"].signAndSendTransaction({
        transaction: v0Bytes,
      })
    ).rejects.toMatchObject({ code: 4001 });
  });

  it("reports LIMITED_FROZEN instead of throwing when a provider object is frozen", async () => {
    const frozenProvider = Object.freeze({
      async signTransaction(tx: unknown) {
        return tx;
      },
      async signMessage(m: Uint8Array) {
        return m;
      },
    });

    const res = wrapLegacyProvider(frozenProvider, "FrozenWallet", {
      interceptRequest: async () => ({ allow: true }),
    });

    expect(res.status).toBe("LIMITED_FROZEN");
    expect(res.frozenMethods).toEqual(
      expect.arrayContaining(["signTransaction", "signMessage"])
    );

    const proxySpy = vi.fn(
      async (_req: { base64Transactions?: string[] }) => ({
        allow: false,
        reason: "Proxy blocked",
      })
    );
    const proxied = createFrozenProviderProxy(frozenProvider, "FrozenWallet", {
      interceptRequest: proxySpy,
    });
    await expect(proxied.signTransaction(makeSampleTx().tx)).rejects.toMatchObject({
      code: 4001,
    });
    expect(proxySpy).toHaveBeenCalledTimes(1);
    expect(proxySpy.mock.calls[0]?.[0]?.base64Transactions).toHaveLength(1);
  });

  it("extracts base58 transactions from EIP-1193 request() and inspects solana:signIn", async () => {
    const { tx } = makeSampleTx();
    const rawBytes = tx.serialize({
      requireAllSignatures: false,
      verifySignatures: false,
    });
    const base58Tx = bs58.encode(rawBytes);

    const requestSpy = vi.fn(
      async (_req: { base64Transactions?: string[] }) => ({ allow: true })
    );
    const provider = {
      async request(payload: { method: string; params?: Record<string, unknown> }) {
        return payload.method;
      },
    };
    wrapLegacyProvider(provider, "Phantom", { interceptRequest: requestSpy });

    await provider.request({
      method: "signTransaction",
      params: { message: base58Tx },
    });
    expect(requestSpy).toHaveBeenCalledTimes(1);
    expect(requestSpy.mock.calls[0]?.[0]?.base64Transactions?.[0]).toBeTruthy();

    const siwsSpy = vi.fn(
      async (_req: { walletMethod?: string; signInInput?: { domain?: string } }) => ({
        allow: false,
        reason: "Cross-domain SIWS",
      })
    );
    const stdWallet = {
      name: "Backpack",
      features: {
        "solana:signIn": {
          version: "1.0.0",
          async signIn(..._inputs: Array<{ domain?: string; statement?: string }>) {
            return [];
          },
        },
      },
    };
    wrapWalletStandardWallet(stdWallet, { interceptRequest: siwsSpy });
    await expect(
      stdWallet.features["solana:signIn"].signIn({
        domain: "app.jup.ag",
        statement: "Sign in",
      })
    ).rejects.toMatchObject({ code: 4001 });
    expect(siwsSpy.mock.calls[0]?.[0]?.walletMethod).toBe("signIn");
    expect(siwsSpy.mock.calls[0]?.[0]?.signInInput?.domain).toBe("app.jup.ag");
  });
});
