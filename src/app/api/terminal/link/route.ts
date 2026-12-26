import { publicClaimUrl } from "@/lib/airdrop-action";
import { lookAtLink } from "@/lib/site-look";
import { terminalRoute } from "@/lib/terminal-route";

export const maxDuration = 45;

/** Opens a link for someone, so they don't have to. Nothing is stored. */
export const POST = terminalRoute("web-ai", 8192, async ({ url }) => {
  try {
    if (typeof url !== "string" || url.length > 2048) throw new Error("Not a link");
    publicClaimUrl(url);
  } catch {
    return { status: 400, body: { error: "Enter a public web address." } };
  }
  return { body: { facts: await lookAtLink(url) } };
});
