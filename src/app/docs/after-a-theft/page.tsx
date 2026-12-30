import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";

export const metadata = docMetadata("after-a-theft");

export default function DocsPage() {
  return <DocArticle slug="after-a-theft" />;
}
