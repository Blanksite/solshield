import { request } from "node:https";

// All callers supply fixed provider URLs. Windows development networks can time
// out during Undici's connection negotiation even when the RPC is reachable.
export async function incidentPublicFetch(url: URL | string, init: RequestInit): Promise<Response> {
  if (process.platform !== "win32") return fetch(url, { ...init, redirect: "error" });
  return new Promise((resolve, reject) => {
    const client = request(url, {
      method: init.method ?? "GET",
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      family: 4, minVersion: "TLSv1.2", maxVersion: "TLSv1.2",
      signal: init.signal ?? undefined,
    }, incoming => {
      const status = incoming.statusCode ?? 502;
      incoming.on("error", reject);
      if (status < 200 || status >= 300) {
        incoming.resume();
        resolve(new Response(null, { status }));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      incoming.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) {
          incoming.destroy(new Error("Provider response too large."));
          return;
        }
        chunks.push(chunk);
      });
      incoming.on("end", () => resolve(new Response(Buffer.concat(chunks).toString("utf8"), { status })));
    });
    client.on("error", reject);
    client.end(typeof init.body === "string" ? init.body : undefined);
  });
}
