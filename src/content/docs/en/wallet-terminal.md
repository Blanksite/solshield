# Wallet Terminal
Paste almost anything and ask about it. This is an early version, and it grows every week.

[Open Wallet Terminal](/terminal)

## Tell Perisai what happened
Perisai is the agent inside the terminal. You don’t need to know which check you need. Just tell it, like “My USDC is gone, I clicked an airdrop link last night”.

1. It asks for what is missing, such as your public wallet address.
2. It picks the checks itself: which payment looks strange, how they got in, where the money went, and what can still be taken.
3. You get one answer with a list of what to do, in the right order.

An AI from Venice picks the next check, from a fixed list. It never decides if something is dangerous. Our rules do that. It doesn’t see your address, and it can’t move money.

> [!warning] Never type your recovery phrase
> Perisai never needs it. If you paste one by mistake, the page stops before anything is sent.

## What it reads
- **A wallet**: which apps can still take coins out of it, on Solana and seven other networks.
- **A coin**: if it’s a copy, if you can sell it, and who controls it.
- **A link**: if the address is a known scam or a copy of a well-known site.
- **A transaction**: what was sent, and what came back.
- **A screenshot**: what the message wants from you, and which tricks it uses.

After a check you can ask questions, like “What should I do first?”. The AI explains the result. It can’t change it.

## Follow the money
Was money stolen from your wallet? Paste the transaction and press **Follow the money**.

1. We start at the wallet that got your coins.
2. We follow the largest part of the money, step by step: swaps, new wallets, and moves to another network.
3. We stop when it reaches an exchange, when it sits still, or when we can’t see further. We tell you which one.

Each step has its own proof that you can open. When other money is mixed in, we say so, because from there on not all of it is yours.

![An example with made-up wallets. The money went through one new wallet and ended at an exchange.](/docs-art/follow-the-money.webp 560x684)

## How did they get in?
Press **How did they get in?** after a theft. We read the transaction and what happened around it, then ask a few short questions. You get the most likely cause and what to do first.

The common causes are a leaked recovery phrase, a fake app, a fake website, an old permission, and a copied address from your history.

![An example. The answers point to the device, so that comes first.](/docs-art/how-did-they-get-in.webp 560x582)

> [!warning] This shows where money went, not who took it
> A wallet address isn’t a name. Don’t accuse a person because of a trail.

## Share a result
**Share result** makes a picture without your address in it.
