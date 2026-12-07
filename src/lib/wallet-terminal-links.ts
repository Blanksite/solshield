export interface TerminalWalletTarget {
  address: string;
  network: string;
}

export function walletDetoxHref(wallet?: TerminalWalletTarget | null) {
  if (!wallet) return "/wallet-detox";
  const params = new URLSearchParams({ address: wallet.address, network: wallet.network });
  return `/wallet-detox?${params}`;
}

export function walletIncidentHref(wallet?: TerminalWalletTarget | null) {
  if (!wallet) return "/wallet-incident";
  const params = new URLSearchParams({ address: wallet.address, network: wallet.network });
  return `/wallet-incident?${params}#incident-start-card`;
}
