import dns from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { readPublicBody, requestPublicHttp } from "../src/lib/buildcheck/url-safety";
import { hasChromiumEgressPolicy, startChromiumEgress } from "../src/lib/buildcheck/chromium-egress";

describe("public HTTP transport", () => {
  it("honors ordinary caller cancellation while hostname resolution is pending", async () => {
    let endLookup!: (records: LookupAddress[]) => void;
    const lookup = vi.spyOn(dns, "lookup").mockReturnValue(
      new Promise<LookupAddress[]>(resolve => { endLookup = resolve; }) as never
    );
    try {
      const controller = new AbortController();
      const request = requestPublicHttp("https://project.example/report", {signal: controller.signal});
      await Promise.resolve();
      controller.abort();
      await expect(request).rejects.toMatchObject({name: "AbortError"});
    } finally {
      endLookup([{address: "1.1.1.1", family: 4}]);
      lookup.mockRestore();
    }
  });

  it("pins a resolved address while retaining the HTTPS authority and decoding the response", async () => {
    const dnsLookup = vi.spyOn(dns, "lookup").mockResolvedValue([{address: "1.1.1.1", family: 4}] as never);
    const tlsRequest = vi.spyOn(https, "request");
    const selected = vi.fn();
    try {
      tlsRequest.mockImplementation((...args: unknown[]) => {
        const [url, options, onResponse] = args as [URL, https.RequestOptions, (res: http.IncomingMessage) => void];
        expect(url.hostname).toBe("project.example");
        expect(options.headers).toMatchObject({host: "project.example"});
        options.lookup!("project.example", {family: 4}, selected);
        const req = Object.assign(new EventEmitter(), {end() {
          const body = Readable.from([gzipSync("valid response")]);
          onResponse(Object.assign(body, {
            headers: {"content-encoding": "gzip"}, rawHeaders: ["Content-Encoding", "gzip"], statusCode: 200,
          }) as http.IncomingMessage);
        }});
        return req as http.ClientRequest;
      });
      const response = await requestPublicHttp("https://project.example/details");
      expect((await readPublicBody(response, 20)).toString()).toBe("valid response");
      expect(selected).toHaveBeenCalledWith(null, "1.1.1.1", 4);
      expect(dnsLookup).toHaveBeenCalledTimes(1);
    } finally {
      tlsRequest.mockRestore();
      dnsLookup.mockRestore();
    }
  });

  it("reads complete JSON and ends an HTML preview at its byte budget", async () => {
    const response = new Response('{"value":"ok"}');
    expect(JSON.parse((await readPublicBody(response, 16)).toString())).toEqual({value: "ok"});
    const cancel = vi.fn();
    const preview = new Response(new ReadableStream({
      start(controller) { controller.enqueue(Buffer.from("a page title")); },
      cancel,
    }));
    expect((await readPublicBody(preview, 6, true)).toString()).toBe("a page");
    expect(cancel).toHaveBeenCalledTimes(1);
    await expect(readPublicBody(new Response("four"), 3)).rejects.toThrow("byte limit");
  });

  it("recognizes the managed Chromium launch profile and declines an unmanaged runner", async () => {
    const egress = await startChromiumEgress();
    try {
      expect(hasChromiumEgressPolicy(egress.args)).toBe(true);
      expect(hasChromiumEgressPolicy(["--headless"])).toBe(false);
    } finally { egress.close(); }
  });
});
