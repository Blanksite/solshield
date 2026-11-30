import { describe, expect, it } from "vitest";
import { resolveRequestedScan, type XMentionItem } from "../worker/x-client";

const author = "529705057";
const pinId = "2123531512956297378";
const mint = "3dYyBUHav1bc72aFueXuFiofEGgiXr2uXfsvxGXSpump";
const other = "3LxAanRx5DLwLTNuAsquANu3wp4Ck2tjbdqGjdgTpump";
const profilePath = "/2/users/" + author;
const pinPath = "/2/tweets/" + pinId;
const profile = { id: author, username: "Try_Hush", protected: false, pinned_tweet_id: pinId };
const pin = { id: pinId, author_id: author,
  text: "Meet Hush: \n\nCopytraders need your wallet, the coin, and the size in one shot. Hush hides the size. The chart only sees a new wallet buy.\n\nCA: " + mint + " https://t.co/8VLHpxYIep",
  entities: { urls: [{ url: "https://t.co/8VLHpxYIep", expanded_url: "https://twitter.com/Try_Hush/status/" + pinId + "/photo/1" }] } };
const expansionError = { type: "https://api.x.com/2/problems/resource-not-found", resource_id: pinId, parameter: "pinned_tweet_id" };

async function resolve(bot: string, direct: Response, options: { expanded?: boolean; bio?: string } = {}) {
  const calls: string[] = [];
  const mention: XMentionItem = {
    id: "2126384849078628670", authorId: "2061820506010161152", inReplyToUserId: author, expandedUrls: [],
    text: "@Try_Hush @solanamobile @" + bot, visibleReply: { text: "@" + bot, addressedBotId: "99" },
    referencedTweets: [{ type: "replied_to", id: "2126315985770823686", authorId: author, authorUsername: "Try_Hush", text: "Mobile demo" }],
  };
  const found = await resolveRequestedScan(mention, { botHandle: bot, bearerToken: "fixture", appPublicUrl: "https://example.test" }, "99", {
    maxRateLimitRetries: 0,
    fetchImpl: async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("https://api.x.com");
      expect(init?.method ?? "GET").toBe("GET");
      calls.push(url.pathname);
      if (url.pathname === profilePath) return Response.json({
        data: { ...profile, description: options.bio },
        ...(options.expanded ? { includes: { tweets: [pin] } } : { errors: [expansionError] }),
      });
      if (url.pathname === pinPath) {
        expect(url.searchParams.get("tweet.fields")?.split(",")).toEqual(expect.arrayContaining(["author_id", "note_tweet", "referenced_tweets"]));
        return direct;
      }
      if (url.pathname === profilePath + "/tweets") return Response.json({ data: [] });
      throw new Error("Unexpected lookup " + url.pathname);
    },
  });
  return { found, calls };
}

describe("an X profile whose pinned post expansion is missing", () => {
  it.each(["usesolshield", "SolShieldScan"])("reads the declared pin directly for @%s before trying its timeline", async bot => {
    const { found, calls } = await resolve(bot, Response.json({ data: pin }));
    expect(calls).toEqual([profilePath, pinPath]);
    expect(found).toMatchObject({ target: mint, source: "pinned post", contractOrigin: { address: mint, handle: "Try_Hush", postId: pinId } });
  });

  it("avoids a second lookup for an expanded pin", async () => {
    const { found, calls } = await resolve("usesolshield", new Response(null, { status: 500 }), { expanded: true });
    expect(found?.target).toBe(mint);
    expect(calls).toEqual([profilePath]);
  });

  it.each([403, 404, 200])("continues normal resolution when the named pin is unavailable (HTTP %s)", async status => {
    const { found, calls } = await resolve("usesolshield", Response.json({ errors: [expansionError] }, { status }));
    expect(found).toBeNull();
    expect(calls).toEqual([profilePath, pinPath, profilePath + "/tweets"]);
  });

  it.each([
    { ...pin, id: "999" }, { ...pin, author_id: "999" }, { ...pin, in_reply_to_user_id: "999" },
    ...["quoted", "replied_to", "retweeted"].map(type => ({ ...pin, referenced_tweets: [{ type, id: "999" }] })),
    { ...pin, text: "CA: " + mint + "\nCA: " + other },
  ])("rejects wrong IDs, referenced posts, and conflicting addresses", async post => {
    expect((await resolve("usesolshield", Response.json({ data: post }))).found).toBeNull();
  });

  it("rejects a different contract in the bio and the directly retrieved pin", async () => {
    expect((await resolve("usesolshield", Response.json({ data: pin }), { bio: "CA: " + other })).found).toBeNull();
  });

  it("propagates a transient X failure so polling can retry the mention", async () => {
    await expect(resolve("usesolshield", new Response(null, { status: 503 }))).rejects.toMatchObject({ status: 503 });
  });
});
