import { PublicKey } from "@solana/web3.js";
import { PUMP_PROGRAM_ID, pumpCurveForMint } from "../holder-vaults";
import type { PumpCreatorFeeRoute } from "./types";

const feesProgram = new PublicKey("pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ");
const curveDiscriminator = Buffer.from([23, 183, 248, 55, 96, 216, 172, 96]);
const sharingDiscriminator = Buffer.from([216, 74, 9, 0, 56, 140, 93, 75]);

interface RpcAccount {
  owner: string;
  executable: boolean;
  data: [string, string];
}

function accountData(account: RpcAccount | null, owner: PublicKey, prefix: Buffer) {
  if (!account || account.executable !== false || account.owner !== owner.toBase58() ||
      !Array.isArray(account.data) || account.data[1] !== "base64" || typeof account.data[0] !== "string" ||
      account.data[0].length > 4096) return;
  const data = Buffer.from(account.data[0], "base64");
  return data.subarray(0, prefix.length).equals(prefix) ? data : undefined;
}

/** Reads the curve and its mint-specific fee account at the same finalized slot. */
export async function collectPumpCreatorFees(
  mint: PublicKey,
  readAccounts: (addresses: string[]) => Promise<{ context: { slot: number }; value: (RpcAccount | null)[] } | null>,
): Promise<PumpCreatorFeeRoute | undefined> {
  const curve = pumpCurveForMint(mint);
  const [sharingConfig, bump] = PublicKey.findProgramAddressSync([Buffer.from("sharing-config"), mint.toBuffer()], feesProgram);
  const response = await readAccounts([curve.toBase58(), sharingConfig.toBase58()]);
  if (!response || !Array.isArray(response.value) || response.value.length !== 2) return;
  const slot = response.context?.slot;
  const [curveAccount, sharingAccount] = response.value;
  const data = accountData(curveAccount, PUMP_PROGRAM_ID, curveDiscriminator);
  if (!data || data.length < 81 || data[48] > 1 || !Number.isSafeInteger(slot) || slot <= 0) return;
  // Pump IDL: five u64 fields and the complete flag precede the configured creator.
  const creator = new PublicKey(data.subarray(49, 81));
  const base: PumpCreatorFeeRoute = { slot, curve: curve.toBase58(), graduated: data[48] === 1,
    status: "unverified", recipients: [] };
  if (!creator.equals(sharingConfig)) {
    // A curve without a valid creator address cannot establish any recipient.
    return PublicKey.isOnCurve(creator.toBytes()) && !creator.equals(PublicKey.default)
      ? { ...base, status: "single", recipients: [{ address: creator.toBase58(), shareBps: 10_000 }] }
      : base;
  }
  base.sharingConfig = sharingConfig.toBase58();
  const config = accountData(sharingAccount, feesProgram, sharingDiscriminator);
  // Pump Fees IDL: bump, version, status, mint, admin, admin_revoked, then shareholder vector.
  if (!config || config.length < 80 || config[8] !== bump || ![1, 2].includes(config[9]) ||
      config[10] > 1 || !config.subarray(11, 43).equals(mint.toBuffer()) || config[75] > 1) return base;
  if (config[10] === 0) return { ...base, status: "paused" };
  const count = config.readUInt32LE(76);
  if (count < 1 || count > 10 || config.length < 80 + count * 34) return base;
  const recipients = Array.from({ length: count }, (_, index) => {
    const start = 80 + index * 34;
    return { address: new PublicKey(config.subarray(start, start + 32)).toBase58(), shareBps: config.readUInt16LE(start + 32) };
  });
  if (recipients.some(entry => entry.shareBps === 0 || entry.address === PublicKey.default.toBase58()) ||
      new Set(recipients.map(entry => entry.address)).size !== count ||
      recipients.reduce((total, entry) => total + entry.shareBps, 0) !== 10_000) return base;
  return { ...base, status: "shared", recipients };
}
