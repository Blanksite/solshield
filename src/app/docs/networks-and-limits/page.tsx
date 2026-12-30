import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";

export const metadata = docMetadata("networks-and-limits");

export default function DocsPage() {
  return <DocArticle slug="networks-and-limits" />;
}
