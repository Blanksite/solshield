# Browser Guard
A Chrome extension that looks at a wallet request before your wallet opens.

[Add it from the Chrome Web Store](https://chromewebstore.google.com/detail/solshield-browser-guard/dkddplibjobnngcgdhiglallpgclfhih)

## What happens when a site asks for something
1. A website asks your wallet to sign.
2. Browser Guard opens first and shows what the request would do, on Solana and on Ethereum-style networks.
3. You decide. If you continue, your own wallet still asks you to sign.

![A request that gives a hacked app access to your coins.](/docs-art/browser-guard-warning.webp 560x242)

## What it warns you about
- A permission without a limit
- A site that looks like a well-known one
- An app that is on our list of hacked apps
- A copied address that was swapped for a lookalike
- A website that asks you to paste a command on your computer

## Claim Only
Turn on **Claim Only** when you visit a page to claim something. In that tab, the site can see your address, but Browser Guard blocks supported requests on Ethereum-style networks that could move your coins.

## Try it without risk
The [signing demo](/demos/browser-guard/index.html) uses a pretend wallet, so you can see every warning.

> [!warning] It can’t see everything
> A wallet can also get requests in ways that Browser Guard doesn’t see, for example through a phone. Always read what your wallet shows you.
