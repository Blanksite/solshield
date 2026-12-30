import type { Metadata } from "next";
import { docHref, docPages, type DocSlug } from "./nav";

export function docMetadata(slug: DocSlug): Metadata {
  const page = docPages.find(item => item.slug === slug)!;
  const title = page.title + " | SolShield Docs", description = page.about, url = docHref(page.slug);
  return { title, description, alternates: { canonical: url }, openGraph: { title, description, url, images: ["/og-image.jpg?v=3"] }, twitter: { card: "summary_large_image", title, description, images: ["/og-image.jpg?v=3"] } };
}
