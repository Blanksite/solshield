import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";

export const metadata = docMetadata("contact");

export default function DocsPage() {
  return <DocArticle slug="contact" />;
}
