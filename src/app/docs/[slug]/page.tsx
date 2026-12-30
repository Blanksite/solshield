import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DocArticle from "@/components/docs/DocArticle";
import { docMetadata } from "@/lib/docs/metadata";
import { docPages, findDoc } from "@/lib/docs/nav";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => docPages.filter(page => page.slug !== "introduction").map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return docMetadata((await params).slug);
}

export default async function DocPageRoute({ params }: Props) {
  const page = findDoc((await params).slug);
  if (!page) notFound();
  return <DocArticle slug={page.slug} />;
}
