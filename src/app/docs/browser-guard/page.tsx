import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";

export const metadata = docMetadata("browser-guard");

export default function DocsPage() {
  return <DocArticle slug="browser-guard" />;
}
