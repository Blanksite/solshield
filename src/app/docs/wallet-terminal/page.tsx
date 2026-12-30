import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";

export const metadata = docMetadata("wallet-terminal");

export default function DocsPage() {
  return <DocArticle slug="wallet-terminal" />;
}
