import { validateRecipientAddress, type RecipientNetwork } from "@/lib/recipient-check";

export type Contact = { name: string; address: string };
export type ContactBook = { status: "available" | "unavailable" | "damaged"; contacts: Contact[] };
export const contactLimit = 40;

export function contactKey(network: RecipientNetwork) {
  return "solshield.recipient-check.contacts.v1." + network;
}

export function validContactName(name: string) {
  return name === name.trim() && name.length > 0 && name.length <= 60 && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(name);
}

export function readContacts(network: RecipientNetwork): ContactBook {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(contactKey(network));
  } catch {
    return { status: "unavailable", contacts: [] };
  }
  if (raw === null) return { status: "available", contacts: [] };
  const damaged: ContactBook = { status: "damaged", contacts: [] };
  if (raw.length > 16000) return damaged;
  try {
    const records: unknown = JSON.parse(raw);
    if (!Array.isArray(records) || records.length > contactLimit) return damaged;
    const contacts: Contact[] = [];
    const seen = new Set<string>();
    for (const item of records) {
      if (!item || typeof item.name !== "string" || !validContactName(item.name) || typeof item.address !== "string") return damaged;
      const parsed = validateRecipientAddress(network, item.address);
      if (!parsed.ok || seen.has(parsed.address)) return damaged;
      seen.add(parsed.address);
      contacts.push({ name: item.name, address: parsed.address });
    }
    return { status: "available", contacts };
  } catch {
    return damaged;
  }
}

export function persistContacts(network: RecipientNetwork, contacts: Contact[]) {
  try {
    if (contacts.length) window.localStorage.setItem(contactKey(network), JSON.stringify(contacts));
    else window.localStorage.removeItem(contactKey(network));
    return true;
  } catch {
    return false;
  }
}
