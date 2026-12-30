import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";

export const metadata = docMetadata("how-we-check");

export default function DocsPage() {
  return <DocArticle slug="how-we-check" />;
}
