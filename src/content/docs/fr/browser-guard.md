# Browser Guard
Une extension Chrome qui examine une demande avant l’ouverture de votre portefeuille.

[L’ajouter depuis le Chrome Web Store](https://chromewebstore.google.com/detail/solshield-browser-guard/dkddplibjobnngcgdhiglallpgclfhih)

## Ce qui se passe quand un site demande quelque chose
1. Un site demande à votre portefeuille de signer.
2. Browser Guard s’ouvre d’abord et montre ce que ferait la demande, sur Solana et sur les réseaux de type Ethereum.
3. Vous décidez. Si vous continuez, votre propre portefeuille vous demande encore de signer.

![Une demande qui donne à une application piratée l’accès à vos tokens.](/docs-art/browser-guard-warning.webp 560x242)

## Ce qu’il signale
- Une autorisation sans limite
- Un site qui ressemble à un site connu
- Une application de notre liste d’applications piratées
- Une adresse copiée, remplacée par une adresse ressemblante
- Un site qui vous demande de coller une commande sur votre ordinateur

## Claim Only
Activez **Claim Only** quand vous visitez une page pour réclamer quelque chose. Dans cet onglet, le site peut voir votre adresse, mais Browser Guard bloque les demandes prises en charge, sur les réseaux de type Ethereum, qui pourraient déplacer vos tokens.

## Essayer sans risque
La [démo de signature](/demos/browser-guard/index.html) utilise un faux portefeuille, pour que vous puissiez voir chaque alerte.

> [!warning] Il ne voit pas tout
> Un portefeuille peut aussi recevoir des demandes que Browser Guard ne voit pas, par exemple via un téléphone. Lisez toujours ce que montre votre portefeuille.
