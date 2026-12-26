/** The part of a hostname that someone registers: "app.example.co.uk" becomes "example.co.uk". */
export function toRegistrableDomain(hostname: string): string {
  const parts = hostname.toLowerCase().split(".").filter(Boolean);
  if (parts.length <= 2) return hostname.toLowerCase();
  const sldSecond = new Set(["co", "com", "org", "net", "gov", "edu", "ac"]);
  if (parts[parts.length - 1].length === 2 && sldSecond.has(parts[parts.length - 2])) return parts.slice(-3).join(".");
  return parts.slice(-2).join(".");
}

/** rdap.org knows every registry but turns busy callers away. The largest registries can be asked directly. */
const REGISTRIES: Record<string, string> = {
  com: "https://rdap.verisign.com/com/v1/domain/", net: "https://rdap.verisign.com/net/v1/domain/",
  org: "https://rdap.publicinterestregistry.org/rdap/domain/", xyz: "https://rdap.centralnic.com/xyz/domain/",
};

export interface DomainAge { createdAt: string | null; ageDays: number | null }

async function firstGood(answers: Promise<Response | null>[]): Promise<Response | null> {
  return Promise.any(answers.map(answer => answer.then(response => response?.ok ? response : Promise.reject(new Error("No answer"))))).catch(() => null);
}

/** When a domain was registered, from the public registry. Some country domains don't publish this. */
export async function lookupDomainAge(registrableDomain: string, timeoutMs = 5000): Promise<DomainAge> {
  const unknown = { createdAt: null, ageDays: null };
  const ask = (base: string) => fetch(base + encodeURIComponent(registrableDomain), {
    headers: { "User-Agent": "SolShield-BuildCheck/1.0" }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store",
  });
  try {
    const direct = REGISTRIES[registrableDomain.split(".").at(-1) ?? ""];
    // Both at once: some registries are slow, and one answer is enough.
    const [shared, registry] = [ask("https://rdap.org/domain/").catch(() => null), direct ? ask(direct).catch(() => null) : null];
    const response = await firstGood(registry ? [shared, registry] : [shared]);
    if (!response?.ok) return unknown;
    const data = await response.json() as { events?: Array<{ eventAction?: string; eventDate?: string }> } | null;
    const createdAt = Array.isArray(data?.events)
      ? data.events.find(event => event.eventAction === "registration" && event.eventDate)?.eventDate : undefined;
    if (!createdAt) return unknown;
    const time = Date.parse(createdAt);
    return { createdAt, ageDays: Number.isFinite(time) ? Math.max(0, Math.round((Date.now() - time) / 86_400_000)) : null };
  } catch {
    return unknown;
  }
}
