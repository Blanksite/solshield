"use client";

import { useSiteLanguage } from "@/components/SiteLanguage";
import { walletText } from "./wallet-copy";

export function useWalletCopy() {
  const { lang } = useSiteLanguage();
  return { lang, t: (message: string, values?: Record<string, string | number>) => walletText(lang, message, values) };
}

export function WalletText({ message }: { message: string }) {
  const { t } = useWalletCopy();
  return <>{t(message)}</>;
}
