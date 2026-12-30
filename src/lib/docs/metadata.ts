import type { Metadata } from "next";
import { docHref, findDoc } from "./nav";

export function docMetadata(slug: string): Metadata {
  const page = findDoc(slug);
  if (!page) return {};
  const title = page.title + " | SolShield Docs", description = page.about, url = docHref(page.slug);
  return { title, description, alternates: { canonical: url }, openGraph: { title, description, url, images: ["/og-image.jpg?v=3"] }, twitter: { card: "summary_large_image", title, description, images: ["/og-image.jpg?v=3"] } };
}
