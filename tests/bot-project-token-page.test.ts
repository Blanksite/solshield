import { describe, expect, it } from "vitest";
import { resolveRequestedScan, type XMentionItem } from "../worker/x-client";

const home = "https://usecastai.xyz/";
const cast = "3LxAanRx5DLwLTNuAsquANu3wp4Ck2tjbdqGjdgTpump";
const other = "DhLqheMQTimWUHdiQ2NR4jdLuhnrxHmFJ2ofMpdipump";
const social = '<a href="https://x.com/trycastai">X</a>';
const section = '<a href="/flywheel">Flywheel</a>';
const label = '<p>$CAST<!-- --> mint<!-- --> <a href="https://solscan.io/token/' + cast + '">3LxA…pump</a></p>';

async function check(homeHtml = social + section, detail: string | Response = label) {
  const calls: string[] = [];
  const mention: XMentionItem = {
    id: "15", text: "@trycastai @SolShieldScan", visibleReply: { text: "@SolShieldScan", addressedBotId: "99" },
    authorId: "12", inReplyToUserId: "42", expandedUrls: [],
    referencedTweets: [{ id: "14", type: "replied_to", authorUsername: "trycastai", authorId: "42", text: "Our CAST chart " + home }],
  };
  const fetchImpl: typeof fetch = async input => {
    const path = new URL(String(input)).pathname;
    if (path === "/2/users/42") return Response.json({ data: { id: "42", username: "trycastai", url: home } });
    if (path === "/2/users/42/tweets") return Response.json({ data: [{ id: "14", author_id: "42", text: "Chart at " + home }] });
    throw new Error("Unexpected X request");
  };
  const result = await resolveRequestedScan(mention, {
    botHandle: "SolShieldScan", appPublicUrl: "https://example.test", bearerToken: "test-only",
  }, "99", {
    fetchImpl,
    fetchProjectHomepage: async (url, init) => {
      calls.push(url);
      expect(init.redirect).toBe("manual");
      expect(new Headers(init.headers).has("authorization")).toBe(false);
      expect(init.signal).toBeTruthy();
      const html = url === home ? homeHtml : detail;
      return typeof html === "string" ? new Response(html, { headers: { "content-type": "text/html" } }) : html;
    },
  });
  return { calls, result };
}

describe("project-published token detail page", () => {
  it.each(["flywheel", "tokenomics"])("resolves one explicitly labeled mint on /%s", async sectionName => {
    const page = home + sectionName;
    const homeHtml = social + '<a href="/coin/' + other + '">Other launch</a><a href="' + page + '">Details</a>';
    const { result, calls } = await check(homeHtml, '<p>Treasury <a href="https://solscan.io/account/' + other + '">Wallet</a></p>' + label);
    expect(calls).toEqual([home, page]);
    expect(result).toMatchObject({ target: cast, contractOrigin: { venue: "token explorer", handle: "trycastai" } });
    expect(result?.extraText).toContain(page);
  });

  it.each([
    ['external link', social + '<a href="https://elsewhere.test/flywheel">More</a>'],
    ['redirect path with query', social + '<a href="/flywheel?next=https://elsewhere.test">More</a>'],
    ['two distinct detail pages', social + section + '<a href="/tokenomics">Token</a>'],
    ['missing project backlink', section],
    ['hidden detail link', social + '<div hidden>' + section + '</div>'],
    ['HTML base overriding navigation', '<base href="https://elsewhere.test/">' + social + section],
  ])("skips %s without requesting a second page", async (_name, html) => {
    const { result, calls } = await check(html);
    expect(result).toBeNull();
    expect(calls).toEqual([home]);
  });

  it.each<[string, string | Response]>([
    ["unlabeled token link", label.replace("$CAST<!-- --> mint", "Featured")],
    ["another token's conflicting explorer link", label + '<p><a href="https://solscan.io/token/' + other + '">Another token</a></p>'],
    ["mismatched displayed mint", label.replace("3LxA…pump", "DhLq…pump")],
    ["treasury link labeled mint", label.replace("/token/", "/account/")],
    ["product listing link labeled mint", label.replace("solscan.io/token/", "pump.fun/coin/")],
    ["mint label outside the anchor's row", '<p>$CAST mint</p><p><a href="https://solscan.io/token/' + cast + '">3LxA…pump</a></p>'],
    ["unspecified label in a hidden row", '<div hidden>' + label + '</div>'],
    ["nested navigation", '<a href="/tokenomics">Keep following</a>'],
    ["redirect response", new Response(null, { status: 302, headers: { location: "https://elsewhere.test" } })],
    ["non-HTML detail", new Response(label, { headers: { "content-type": "text/plain" } })],
    ["oversized detail", label + "x".repeat(128 * 1024)],
  ])("declines %s", async (_name, detail) => {
    const { result, calls } = await check(social + section, detail);
    expect(calls).toEqual([home, home + "flywheel"]);
    expect(result).toBeNull();
  });
});
