# 0001. Une PWA plutôt qu'une app native

- Statut : accepté
- Date : 2026-12-22

## Contexte

Frigolo sert surtout en magasin, sur un téléphone, avec un réseau parfois absent. Le projet est mené
par une seule personne. Une liste se partage avec des proches qui n'ont pas forcément le même
téléphone.

## Décision

Frigolo est une web app installable (PWA), sans version App Store ni Play Store.

## Conséquences

- Un seul code pour iPhone, Android et ordinateur, et une mise en ligne sans validation d'un magasin
  d'applications.
- Rejoindre une liste n'oblige pas à installer une app.
- Le hors ligne repose sur le service worker et sur le stockage du navigateur. Safari est le plus
  restrictif : il peut effacer les données d'un site non installé et peu visité. L'app devra
  encourager l'installation sur l'écran d'accueil.
- Sur iPhone, l'installation passe par le menu de partage, sans invite automatique. Il faudra
  l'expliquer.
- Playwright ne reproduit pas Safari sur iPhone : chaque étape importante se vérifie sur un vrai
  appareil.
