"use client";

import { useSiteLanguage } from "@/components/SiteLanguage";
import { pageCopy } from "@/lib/buildcheck/page-copy";

export function BuildCheckPageText({ name }: { name: keyof typeof pageCopy.en }) {
  const { lang } = useSiteLanguage();
  return pageCopy[lang][name];
}
