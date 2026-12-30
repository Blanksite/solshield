import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";

export const metadata = docMetadata("open-source");

export default function DocsPage() {
  return <DocArticle slug="open-source" />;
}
