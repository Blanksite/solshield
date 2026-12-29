import lists from "./known-places.json";
import type { Place, PlaceKind } from "./terminal-trail";

/*
 * Who an address belongs to, from public lists. Exchange wallets on Solana are the ones exchanges publish themselves
 * (Binance proof of reserves, DefiLlama) or that Helius Orb names. The EVM list comes from Etherscan labels (dawsbot/eth-labels, MIT).
 */
const places = new Map<string, Place>();
const words = (text: string) => text.split(" ").filter(Boolean);
for (const [name, list] of Object.entries(lists.solana.exchange)) for (const address of words(list)) places.set(address, { kind: "exchange", name });
for (const address of words(lists.evm.reported)) places.set("0x" + address, { kind: "reported", name: "Reported wallet" });
for (const address of words(lists.evm.mixer)) places.set("0x" + address, { kind: "mixer", name: "Tornado Cash" });
for (const [name, list] of Object.entries(lists.evm.exchange)) for (const address of words(list)) places.set("0x" + address, { kind: "exchange", name });
// Bridges that hold or forward the money themselves.
for (const [address, name] of [
  ["0x2cff890f0378a11913b6129b2e97417a2c302680", "NEAR Intents"], ["0x4cd00e387622c35bddb9b4c962c136462338bc31", "Relay"], ["F7p3dFrjRTbtRp8FRF6qHLomXbKRBzpvBLjtQcfcgmNe", "Relay"],
]) places.set(address, { kind: "bridge", name });

export const knownPlace = (address: string): Place | null => places.get(address.startsWith("0x") ? address.toLowerCase() : address) ?? null;

/** Programs on Solana that send money to other networks. */
export const SOLANA_BRIDGES: Record<string, string> = {
  src5qyZHqTqecJV4aY6Cb6zDZLMDzrDKKezs22MPHr4: "deBridge", BLZRi6frs4X4DNLw56V4EXai1b6QVESN1BhHBTYM9VcY: "Mayan",
  wormDTUJ6AWPNvk59vGQbDvGJmqbDTdgWgAqcLBCgUb: "Wormhole", CCTPiPYPc6AsJuwueEnWgSgucamXDZwBd53dQ11YiKX3: "Circle CCTP", CCTPV2vPZJS2u2BBsUoscuikbYjnpFmbFsvVuJdgUMQe: "Circle CCTP",
};

const BRIDGE = /bridge|near-intents|^relay|across|stargate|wormhole|mayan|celer|orbiter|synapse|layerzero|cctp|hyperlane|axelar|squid|rhino-fi|owlto|symbiosis/i;
const MIXER = /tornado|mixer|railgun/i;
const REPORTED = /phish|heist|exploit|hack|drainer|scam/i;

const plain = (name: string) => name.replace(/\s*[:|].*$/, "").replace(/\s+(?:dep(?:osit)?|exchange|hot wallet|cold wallet)\b.*$/i, "").replace(/\s*#?\d+$/, "").trim();

export interface AddressTag { slug: string; name: string; tagType: string }
/** Turns the tags of a block explorer into one place. */
export function placeFromTags(tags: AddressTag[], contract: string | null): Place | null {
  const has = (pattern: RegExp) => tags.some(tag => pattern.test(tag.slug));
  const named = tags.find(tag => tag.tagType === "protocol") ?? tags.find(tag => tag.tagType === "name");
  const place = (kind: PlaceKind): Place | null => named && plain(named.name) ? { kind, name: plain(named.name) } : null;
  if (has(REPORTED)) return { kind: "reported", name: "Reported wallet" };
  if (has(MIXER)) return place("mixer");
  if (!has(/^token-contract$/) && has(/^exchange$|^deposit-address$|^centralized-exchange$/)) return place("exchange");
  if (has(BRIDGE)) return place("bridge");
  return contract === null ? null : place("app") ?? (contract ? { kind: "app", name: contract } : null);
}
export const placeFromProject = (id: string, name: string): Place => ({ kind: BRIDGE.test(id) ? "bridge" : MIXER.test(id) ? "mixer" : "app", name });
