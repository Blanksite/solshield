import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";

export const metadata = docMetadata("wallet-detox");

export default function DocsPage() {
  return <DocArticle slug="wallet-detox" />;
}
