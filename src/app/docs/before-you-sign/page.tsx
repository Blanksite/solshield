import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";

export const metadata = docMetadata("before-you-sign");

export default function DocsPage() {
  return <DocArticle slug="before-you-sign" />;
}
