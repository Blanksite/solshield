import { MAX_PHISHING_IMAGE_BYTES, validatePhishingImageDataUrl } from "@/lib/phishing-vision";
import { readImage } from "@/lib/read-image";
import { isSiteLanguage } from "@/lib/site-language";
import { takeTerminalImage } from "@/lib/terminal-quota";
import { terminalRoute } from "@/lib/terminal-route";

export const maxDuration = 60;

/** Reads one screenshot. The picture stays in memory and is never stored. */
export const POST = terminalRoute("web-ai", Math.ceil(MAX_PHISHING_IMAGE_BYTES * 1.4), async ({ image, lang }, clientIp) => {
  const picture = typeof image === "string" ? validatePhishingImageDataUrl(image) : null;
  if (!picture?.ok) return { status: 400, body: { error: "Send a PNG, JPG or WebP picture of up to 4 MB." } };
  const quota = await takeTerminalImage(clientIp);
  if (quota !== "ok") return { status: 429, body: { error: "The daily number of pictures is used up.", limit: quota } };
  return { body: { facts: await readImage(picture.normalizedDataUrl, isSiteLanguage(lang) ? lang : "en") } };
});
