import type { Metadata } from "next";
import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";

export const metadata: Metadata = docMetadata("introduction");

export default function DocsPage() {
  return <DocArticle slug="introduction" />;
}
