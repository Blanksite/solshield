import { describe, expect, it, vi } from "vitest";
import bs58 from "bs58";
import { extractHtmlStopSignals } from "../src/lib/buildcheck/browser-agent";
import { normalizeSavedBuildVerdict, stakingDepositClaim, stakingUsageLabel, withStakingDepositClaim } from "../src/lib/buildcheck/evidence";
import { diffClaimSnapshots, extractClaimsReceiptsLedger } from "../src/lib/buildcheck/claims-receipts";
import { primaryClaim, stakingDepositAmount } from "../src/lib/buildcheck/report-presentation";
import { checkStakingLifecycle } from "../src/lib/buildcheck/staking-deep-check";
import { stakeFastSnapshot, stakeFastWithdrawal } from "../src/lib/buildcheck/stake-fast-lifecycle";
import { collectStakingUsage, STAKE_FAST_HISTORICAL_RECEIPT, stakeFastReceipt, type ParsedStakingTransaction } from "../src/lib/buildcheck/staking-usage";
import type { BrowserRunSummary, BuildCheckReport, ChainTokenIntelReport, StakingUsage } from "../src/lib/buildcheck/types";

const program = "FBnvdpMLZFFPGuANzPHvgRoRdW6LpnkqTxB8o6ntBq2X";
const mint = "DhLqheMQTimWUHdiQ2NR4jdLuhnrxHmFJ2ofMpdipump";
const otherMint = "So11111111111111111111111111111111111111112";
const signature = bs58.encode(Buffer.alloc(64, 7));
const tokenProgram = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const chain = { mintAddress: mint, chainFamily: "solana", dexPair: { volume24hUsd: 12, websites: ["https://project.example"] } } as ChainTokenIntelReport;
const browser = { stops: [] } as unknown as BrowserRunSummary;
const projectSite = { ...browser, stops: [{ url: "https://project.example", title: "Staking", textExcerpt: "", stakingProgramIds: [program] }] } as BrowserRunSummary;

function lockTx() {
  const accounts = ["user", "pool", "position", mint, "userATA", "vaultATA"];
  const bal = (accountIndex: number, owner: string, amount: string) => ({ accountIndex, owner, mint, uiTokenAmount: { amount, decimals: 6 } });
  return {
    slot: 100, blockTime: 1795000000,
    transaction: { signatures: [signature], message: {
      accountKeys: accounts.map((pubkey, i) => ({ pubkey, signer: i === 0 })),
      instructions: [{ programId: program, accounts, data: bs58.encode(Buffer.from("1513d02bed3eff570900000000000000", "hex")) }],
    } },
    meta: { err: null, preTokenBalances: [bal(4, "user", "12"), bal(5, "pool", "2")], postTokenBalances: [bal(4, "user", "3"), bal(5, "pool", "11")],
      innerInstructions: [{ index: 0, instructions: [{ programId: tokenProgram, stackHeight: 2,
        parsed: { type: "transferChecked", info: { mint, authority: "user", source: "userATA", destination: "vaultATA", tokenAmount: { amount: "9" } } },
      }] }],
    },
  };
}

describe("BuildCheck mainnet staking", () => {
  it("attributes a successful lock to the exact mint, signer and staking vault", () => {
    expect(stakeFastReceipt(lockTx(), mint)).toEqual({ signature, slot: 100, action: "stake",
      blockTime: 1795000000, amountRaw: "9", decimals: 6, sourceAccount: "userATA", vaultAccount: "vaultATA" });
    expect(stakeFastReceipt(lockTx(), otherMint)).toBeUndefined();
    expect(stakeFastReceipt({ ...lockTx(), meta: { ...lockTx().meta, err: {} } }, mint)).toBeUndefined();
  });

  it.each<[string, (tx: ReturnType<typeof lockTx>) => void]>([
    ["vault creation", tx => { tx.transaction.message.instructions[0].data = bs58.encode(Buffer.alloc(8)); }],
    ["swap program", tx => { tx.transaction.message.instructions[0].programId = otherMint; }],
    ["transfer in a different instruction", tx => { tx.meta.innerInstructions[0].index = 1; }],
    ["different mint", tx => { tx.meta.innerInstructions[0].instructions[0].parsed.info.mint = otherMint; }],
    ["nested swap transfer", tx => { tx.meta.innerInstructions[0].instructions[0].stackHeight = 3; }],
    ["unrelated payment", tx => { tx.meta.innerInstructions[0].instructions[0].parsed.info.destination = "merchant"; }],
    ["amount mismatch", tx => { tx.meta.innerInstructions[0].instructions[0].parsed.info.tokenAmount.amount = "10"; }],
    ["unknown token program", tx => { tx.meta.innerInstructions[0].instructions[0].programId = otherMint; }],
    ["no tokens retained", tx => { tx.meta.postTokenBalances[1].uiTokenAmount.amount = "2"; }],
    ["unrelated inflow into the vault", tx => { tx.meta.postTokenBalances[1].uiTokenAmount.amount = "21"; }],
    ["unrelated outflow from the source", tx => { tx.meta.postTokenBalances[0].uiTokenAmount.amount = "1"; }],
    ["inconsistent token precision", tx => { tx.meta.postTokenBalances[0].uiTokenAmount.decimals = 8; }],
    ["changed source account owner", tx => { tx.meta.postTokenBalances[0].owner = "other"; }],
    ["other owner's account", tx => { tx.meta.postTokenBalances[1].owner = "unrelated"; }],
    ["unsigned authority", tx => { tx.transaction.message.accountKeys[0].signer = false; }],
  ])("rejects %s", (_, change) => {
    const tx = lockTx(); change(tx);
    expect(stakeFastReceipt(tx, mint)).toBeUndefined();
  });

  it("uses finalized bounded RPC history", async () => {
    const rpc = vi.fn().mockResolvedValue({ result: { data: [lockTx()] } });
    const usage = await collectStakingUsage(chain, browser, rpc);
    expect(usage?.receipt?.signature).toBe(signature);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("getTransactionsForAddress", [program, expect.objectContaining({ commitment: "finalized", limit: 20 })]);
  });

  it("supports the standard RPC when enhanced history is unavailable", async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ error: { code: -32601 } })
      .mockResolvedValueOnce({ result: [{ signature, err: null }] }).mockResolvedValueOnce({ result: lockTx() });
    expect((await collectStakingUsage(chain, browser, rpc))?.receipt?.signature).toBe(signature);
  });

  it("separates trading from staking and never attributes another mint's deposit", async () => {
    const rpc = vi.fn().mockResolvedValue({ result: { data: [lockTx()] } });
    const usage = await collectStakingUsage({ ...chain, mintAddress: otherMint }, projectSite, rpc);
    expect(usage).toMatchObject({ inspected: 1, status: "unverified", tradingObserved: true });
    expect(stakingUsageLabel(usage!)).toBe("DEX trading observed. Staking unverified.");
  });

  it("differentiates incomplete RPC reads and revalidates historical receipts", async () => {
    expect((await collectStakingUsage(chain, browser, vi.fn().mockRejectedValue(new Error())))?.status).toBe("unavailable");
    const archived = lockTx();
    archived.transaction.signatures[0] = "5gSGhEE7RhF1F1eGP3EDVoBBLMiMbvndzFm6RWY2bD3LGV7BxZMzrom7FYj1WUc8XF8Vui9QZYf5KbQU4JZPi6Hq";
    const rpc = vi.fn().mockResolvedValueOnce({ result: { data: [] } }).mockResolvedValueOnce({ result: archived });
    expect((await collectStakingUsage(chain, browser, rpc))?.receipt?.signature).toBe(archived.transaction.signatures[0]);
  });

  it("avoids unrelated RPC lookups and ignores ambiguous declarations", async () => {
    const rpc = vi.fn();
    expect(await collectStakingUsage({ ...chain, chainFamily: "evm" }, projectSite, rpc)).toBeUndefined();
    expect(await collectStakingUsage({ ...chain, mintAddress: otherMint }, browser, rpc)).toBeUndefined();
    const foreign = { ...projectSite, stops: [{ ...projectSite.stops[0], url: "https://somewhere.example" }] };
    expect(await collectStakingUsage({ ...chain, mintAddress: otherMint }, foreign, rpc)).toBeUndefined();
    const conflict = { ...projectSite, stops: [{ ...projectSite.stops[0], stakingProgramIds: [program, otherMint] }] };
    expect((await collectStakingUsage(chain, conflict, rpc))?.status).toBe("unverified");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reads labelled mainnet explorer links from the first-party HTML", () => {
    const link = '<a href="https://explorer.solana.com/address/' + program;
    const hidden = '<script>' + link + '">View program</a></script>';
    const devnet = link + '?cluster=devnet">View program</a>';
    expect(extractHtmlStopSignals(hidden + devnet, "https://stakefast.app").stakingProgramIds).toEqual([]);
    expect(extractHtmlStopSignals(hidden + devnet + link + '">View program</a>', "https://stakefast.app").stakingProgramIds).toEqual([program]);
  });
});

describe("Deep Check for a staking claim", () => {
  const pending: StakingUsage = { status: "unverified", mint, programId: program, detail: "Only DEX trading was observed.", tradingObserved: true, inspected: 0 };
  const sample = {
    target: { mintAddress: mint, chainFamily: "solana" }, chain, stakingUsage: pending,
  } as BuildCheckReport;
  const candidate = (sig: string, slot = 100) => ({ signature: sig, slot, err: null, confirmationStatus: "finalized" });

  it("revalidates a known historical deposit and leaves the saved status and score intact", async () => {
    const archived = structuredClone(sample);
    const transaction = lockTx();
    transaction.transaction.signatures[0] = STAKE_FAST_HISTORICAL_RECEIPT;
    const rpc = vi.fn(async (method: string) => method === "getTransaction" ? { result: transaction } : { result: [] });
    expect(await checkStakingLifecycle(archived, undefined, rpc)).toMatchObject({
      status: "verified", previousEvidence: pending.detail, inspected: 1,
      receipt: { signature: STAKE_FAST_HISTORICAL_RECEIPT, amountRaw: "9", slot: 100, vaultAccount: "vaultATA" },
      withdrawals: { status: "incomplete", receipts: [] },
      remaining: expect.arrayContaining([expect.stringMatching(/finalized withdrawal/)]),
    });
    expect(archived).toEqual(sample);
    expect(rpc).toHaveBeenCalledWith("getTransaction", [STAKE_FAST_HISTORICAL_RECEIPT, expect.objectContaining({ commitment: "finalized" })]);
  });

  it("deduplicates history and prioritizes receipts that reference both the mint and the staking program", async () => {
    const recent = Array.from({ length: 24 }, (_, i) => candidate(bs58.encode(Buffer.alloc(64, 31 + i)), 200 - i));
    const shared = candidate(signature);
    const other = { ...sample,
      chain: { ...chain, mintAddress: otherMint }, stakingUsage: { ...pending, mint: otherMint },
    };
    const rpc = vi.fn(async (method: string, [address]: unknown[]) => {
      if (method === "getSignaturesForAddress") return { result: address === otherMint ? [shared] : [...recent.slice(0, 22), shared, shared] };
      const tx = lockTx();
      tx.transaction.signatures[0] = String(address);
      tx.slot = address === signature ? 100 : recent.find((row) => row.signature === address)!.slot;
      return { result: tx };
    });
    expect(await checkStakingLifecycle(other, undefined, rpc)).toMatchObject({ status: "not-found", sampled: 23, inspected: 16, unavailableReads: 0 });
    const inspected = rpc.mock.calls.filter(([method]) => method === "getTransaction").map(([, [address]]) => address);
    expect(inspected[0]).toBe(signature);
    expect(new Set(inspected).size).toBe(16);
  });

  it("checks the supplied signature without substituting the known deposit for it", async () => {
    const tx = lockTx();
    const rpc = vi.fn().mockResolvedValue({ result: tx });
    expect(await checkStakingLifecycle(sample, signature, rpc)).toMatchObject({ status: "verified", suppliedReceipt: "deposit", sampled: 1, inspected: 1 });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("getTransaction", [signature, expect.objectContaining({ commitment: "finalized" })]);
    tx.transaction.message.instructions[0].programId = otherMint;
    const historical = lockTx();
    historical.transaction.signatures[0] = STAKE_FAST_HISTORICAL_RECEIPT;
    rpc.mockResolvedValueOnce({ result: tx }).mockResolvedValueOnce({ result: historical });
    expect(await checkStakingLifecycle(sample, signature, rpc)).toMatchObject({ status: "verified", suppliedReceipt: "not-matched", inspected: 2 });
    rpc.mockResolvedValueOnce({ result: historical }).mockResolvedValueOnce({ result: historical });
    expect(await checkStakingLifecycle(sample, signature, rpc)).toMatchObject({ status: "verified", suppliedReceipt: "unavailable", inspected: 1, unavailableReads: 1 });
  });

  it("shows unavailable data separately from a negative search", async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ error: { code: -32000 } }).mockResolvedValueOnce({ result: [] }).mockResolvedValueOnce({ result: null });
    expect(await checkStakingLifecycle(sample, undefined, rpc)).toMatchObject({ status: "incomplete", inspected: 0, unavailableReads: 2 });
  });

  it("requires a staking claim and an identified, supported program", async () => {
    const rpc = vi.fn();
    const unsupported = { ...sample, stakingUsage: { ...pending, programId: undefined } };
    expect(await checkStakingLifecycle(unsupported, signature, rpc)).toMatchObject({ status: "unsupported-program", inspected: 0 });
    expect(await checkStakingLifecycle({ ...sample, stakingUsage: undefined }, signature, rpc)).toBeUndefined();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("staking claims across BuildCheck surfaces", () => {
  const usage: StakingUsage = { status: "observed", mint, programId: program, detail: "Observed", tradingObserved: true, inspected: 1,
    receipt: { signature, slot: 100, action: "stake" } };
  function report(stakingUsage: StakingUsage): BuildCheckReport {
    return { id: "bc_stake", createdAt: "2026-11-24T00:00:00Z", target: { mintAddress: mint, rawInput: mint },
      chain, evidenceVersion: 3, stakingUsage, componentScores: { claimAlignment: 69 },
      claimsVsProof: [{ claim: "Project website", status: "VERIFIED", evidence: "HTML observed.", source: { label: "Project website" } }] } as BuildCheckReport;
  }

  it("restores the same verified deposit and explorer receipt in the web ledger and X summary without duplicating rows", () => {
    const legacy = report(usage);
    const saved = normalizeSavedBuildVerdict(legacy);
    expect(legacy.claimsVsProof).toHaveLength(1);
    expect(withStakingDepositClaim(saved).claimsVsProof).toEqual(saved.claimsVsProof);
    for (const item of [legacy, saved]) {
      const row = primaryClaim(item)!;
      expect(row).toEqual(saved.claimsVsProof[0]);
      expect(row.evidence).toContain("Withdrawals and rewards remain unverified");
      expect(extractClaimsReceiptsLedger(item).items[0]).toMatchObject({
        id: "receipt:" + row.id, receipt: row.evidence, status: "VERIFIED", sourceUrl: "https://solscan.io/tx/" + signature,
      });
    }
  });

  it("keeps unverified and unavailable checks qualified and avoids cross-program comparisons", () => {
    const sample = report({ ...usage, status: "unverified", receipt: undefined, detail: "No matching deposit in the sample." });
    const baseline = extractClaimsReceiptsLedger(sample);
    expect(baseline.items[0]).toMatchObject({ status: "UNVERIFIED", sourceUrl: undefined });
    const current = extractClaimsReceiptsLedger(report(usage));
    expect(diffClaimSnapshots(baseline, current).newlyVerified).toBe(1);
    const different = extractClaimsReceiptsLedger(report({ ...usage, programId: otherMint }));
    expect(diffClaimSnapshots(baseline, different).changes).toHaveLength(0);
    expect(stakingDepositClaim(report({ ...usage, mint: otherMint }))).toBeUndefined();
    expect(stakingDepositClaim(report({ ...usage, status: "unavailable", receipt: undefined, detail: "RPC unavailable." }))).toMatchObject({
      status: "UNVERIFIED", evidence: "RPC unavailable.",
    });
  });

  it("formats exact token units without floating-point rounding or inventing decimals for an archived receipt", () => {
    expect(stakingDepositAmount({ ...usage.receipt!, amountRaw: "1737651816691000", decimals: 8 })).toBe("17,376,518.16691 tokens");
    expect(stakingDepositAmount({ ...usage.receipt!, amountRaw: "90071992547409930", decimals: 0 })).toBe("90,071,992,547,409,930 tokens");
    expect(stakingDepositAmount({ ...usage.receipt!, amountRaw: "9" })).toBe("9 base units");
    expect(stakingDepositAmount(usage.receipt)).toBeUndefined();
  });
});

describe("Stake Fast withdrawals and current staking state", () => {
  const address = (seed: number) => bs58.encode(Buffer.alloc(32, seed));
  const vault = {
    pool: address(81), account: address(82), position: address(83), wallet: address(84), mint, tokenProgram,
  };
  const destination = address(85);
  const feeAccount = address(86);
  const feeWallet = address(87);
  const withdrawalSig = bs58.encode(Buffer.alloc(64, 87));
  const now = Math.floor(Date.now() / 1000);
  const recentDate = now - 3600;

  function deposit() {
    const tx = lockTx();
    const source = address(88);
    const accounts = [vault.wallet, vault.pool, vault.position, mint, source, vault.account];
    tx.transaction.message.instructions[0].accounts = accounts;
    tx.transaction.message.accountKeys = accounts.map((pubkey, index) => ({ pubkey, signer: index === 0 }));
    for (const [depositor, pool] of [tx.meta.preTokenBalances, tx.meta.postTokenBalances]) {
      depositor.owner = vault.wallet;
      pool.owner = vault.pool;
    }
    Object.assign(tx.meta.innerInstructions[0].instructions[0].parsed.info, { authority: vault.wallet, source, destination: vault.account });
    tx.blockTime = now - 86400;
    return tx;
  }

  function withdrawal(): ParsedStakingTransaction {
    const accounts = [vault.wallet, vault.pool, vault.position, mint, vault.account, destination, feeAccount];
    const balance = (index: number, owner: string, amount: string) => ({ accountIndex: index, owner, mint, uiTokenAmount: { amount, decimals: 6 } });
    function transfer(to: string, amount: string) {
      return { programId: tokenProgram, stackHeight: 2,
        parsed: { type: "transferChecked", info: { mint, source: vault.account, authority: vault.pool, destination: to, tokenAmount: { amount, decimals: 6 } } },
      };
    }
    return {
      slot: 104, blockTime: recentDate, transaction: { signatures: [withdrawalSig], message: {
        accountKeys: accounts.map((pubkey, i) => ({ pubkey, signer: i === 0 })),
        instructions: [{ programId: program, accounts, data: bs58.encode(Buffer.from("b712469c946da122e8030000000000000500000000000000", "hex")) }],
      } },
      meta: { err: null, preTokenBalances: [balance(4, vault.pool, "1500"), balance(5, vault.wallet, "1")],
        postTokenBalances: [balance(4, vault.pool, "500"), balance(5, vault.wallet, "996"), balance(6, feeWallet, "5")],
        innerInstructions: [{ index: 0, instructions: [transfer(destination, "995"), transfer(feeAccount, "5")] }],
      },
    };
  }

  function accountState({ paused = false, unlockAt = 0 } = {}) {
    const poolData = Buffer.alloc(130);
    const positionData = Buffer.alloc(88);
    Buffer.from("d308e82b02987577", "hex").copy(poolData);
    Buffer.from(bs58.decode(mint)).copy(poolData, 40);
    Buffer.from(bs58.decode(tokenProgram)).copy(poolData, 72);
    poolData[128] = Number(paused);
    Buffer.from("aabc8fe47a40f7d0", "hex").copy(positionData);
    Buffer.from(bs58.decode(vault.pool)).copy(positionData, 8);
    Buffer.from(bs58.decode(vault.wallet)).copy(positionData, 40);
    positionData.writeBigUInt64LE(500n, 72);
    positionData.writeBigInt64LE(BigInt(unlockAt), 80);
    return { context: { slot: 110 }, value: [
      { owner: program, data: [poolData.toString("base64"), "base64"] },
      { owner: tokenProgram, data: { parsed: { type: "account", info: {
        mint, owner: vault.pool, state: "initialized", tokenAmount: { amount: "500", decimals: 6 },
      } } } },
      { owner: program, data: [positionData.toString("base64"), "base64"] },
    ] };
  }

  it("attributes the reconciled net withdrawal to the wallet owner and tracks the fee recipient separately", () => {
    expect(stakeFastWithdrawal(withdrawal(), vault)).toEqual({
      signature: withdrawalSig, slot: 104, blockTime: recentDate, grossRaw: "1000",
      payout: { wallet: vault.wallet, tokenAccount: destination, amountRaw: "995", decimals: 6 },
      fee: { wallet: feeWallet, tokenAccount: feeAccount, amountRaw: "5", decimals: 6 },
    });
  });

  it.each<[string, (tx: ParsedStakingTransaction) => void]>([
    ["a spoofed program", tx => { tx.transaction.message.instructions[0].programId = otherMint; }],
    ["a non-withdrawal instruction", tx => { tx.transaction.message.instructions[0].data = bs58.encode(Buffer.alloc(8)); }],
    ["a failed transaction", tx => { tx.meta.err = "failed"; }],
    ["a mismatched vault debit", tx => { tx.meta.postTokenBalances![0].uiTokenAmount.amount = "510"; }],
    ["a mismatched payout credit", tx => { tx.meta.postTokenBalances![1].uiTokenAmount.amount = "1000"; }],
    ["a recipient without signer authority", tx => { tx.transaction.message.accountKeys[0].signer = false; }],
    ["a nested or unrelated payment", tx => { tx.meta.innerInstructions![0].instructions[0].stackHeight = 3; }],
    ["an unrecognized fee split", tx => {
      tx.meta.postTokenBalances![1].uiTokenAmount.amount = "995";
      tx.meta.postTokenBalances![2].uiTokenAmount.amount = "6";
      tx.meta.innerInstructions![0].instructions[0].parsed!.info!.tokenAmount!.amount = "994";
      tx.meta.innerInstructions![0].instructions[1].parsed!.info!.tokenAmount!.amount = "6";
    }],
  ])("rejects %s as a withdrawal payout", (_, alter) => {
    const tx = withdrawal();
    alter(tx);
    expect(stakeFastWithdrawal(tx, vault)).toBeUndefined();
  });

  it("shows the actual on-chain pause flag, balance, and cooldown state independently", () => {
    expect(stakeFastSnapshot(accountState(), vault, now)).toMatchObject({
      deposits: "enabled", balance: { amountRaw: "500" }, position: { wallet: vault.wallet, state: "staked", amountRaw: "500" },
    });
    expect(stakeFastSnapshot(accountState({ paused: true, unlockAt: now + 10 }), vault, now)).toMatchObject({
      deposits: "paused", position: { state: "cooldown", unlockAt: now + 10 },
    });
    expect(stakeFastSnapshot(accountState({ unlockAt: now - 10 }), vault, now)?.position?.state).toBe("withdrawable");
    expect(stakeFastSnapshot(accountState(), { ...vault, mint: otherMint }, now)).toBeUndefined();
    expect(stakeFastSnapshot(accountState(), { ...vault, wallet: feeWallet }, now)?.position).toBeUndefined();
  });

  it("follows the recorded deposit from an already verified report to its exact vault, then checks history and current state", async () => {
    const saved = { target: { mintAddress: mint, chainFamily: "solana" },
      stakingUsage: { status: "observed", mint, programId: program, detail: "Observed", tradingObserved: true, inspected: 1,
        receipt: { signature, slot: 100, action: "stake" } },
    } as BuildCheckReport;
    const rpc = vi.fn(async (method: string, params: unknown[]) => {
      if (method === "getTransaction") return { result: params[0] === signature ? deposit() : withdrawal() };
      if (method === "getSignaturesForAddress") {
        expect(params[0]).toBe(vault.account);
        return { result: [{ signature: withdrawalSig, slot: 104, err: null }, { signature, slot: 100, err: null }] };
      }
      expect(method).toBe("getMultipleAccounts");
      expect(params).toEqual([[vault.pool, vault.account, vault.position], { commitment: "finalized", encoding: "jsonParsed", minContextSlot: 104 }]);
      return { result: accountState() };
    });
    expect(await checkStakingLifecycle(saved, undefined, rpc)).toMatchObject({
      inspected: 2, sampled: 2, unavailableReads: 0,
      withdrawals: { status: "verified", receipts: [{ payout: { wallet: vault.wallet }, fee: { wallet: feeWallet } }] },
      rewards: { status: "no-program-rewards" },
      activity: { recent: "observed", latest: { action: "Withdrawal", slot: 104 }, snapshot: { position: { state: "staked" } } },
    });
    expect(await checkStakingLifecycle(saved, withdrawalSig, rpc)).toMatchObject({ suppliedReceipt: "withdrawal", inspected: 2 });
  });
});
