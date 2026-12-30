import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";

export const metadata = docMetadata("reading-results");

export default function DocsPage() {
  return <DocArticle slug="reading-results" />;
}
