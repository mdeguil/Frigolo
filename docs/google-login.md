# Connexion Google

Ce guide part de zéro. Il sert à créer les identifiants Google de Frigolo, puis à essayer la connexion
sur un iPhone.

Les noms de boutons et de pages sont donnés en anglais, avec leur sens en français. Ta console peut les
afficher traduits.

## 1. Créer le projet Google Cloud

1. Ouvre <https://console.cloud.google.com> et connecte-toi avec ton compte Google.
2. Crée un nouveau projet, appelé par exemple « Frigolo ».
3. Vérifie que ce projet est bien celui qui est sélectionné avant de continuer.

## 2. Régler l'écran de consentement

C'est l'écran que Google montre au moment de se connecter.

1. Dans la console, ouvre la section **Google Auth Platform**.
2. La première fois, elle affiche « Google Auth Platform not configured yet » (pas encore réglée).
   Clique sur **Get started** (commencer).
3. Remplis ce qui est demandé, dont le nom de l'app et une adresse email d'assistance. Ces
   informations se retrouvent ensuite dans la page **Branding** (identité de l'app).
4. Pour le public (page **Audience**), choisis **External** (externe). Un compte Gmail ordinaire n'a
   pas le choix **Internal**.

Laisse l'app au statut **Testing** (en test). Frigolo ne demande que le nom, l'email et le profil :

- aucune validation par Google n'est nécessaire ;
- pas besoin d'ajouter des utilisateurs de test, et aucun avertissement ne s'affiche ;
- l'accès n'expire pas au bout de 7 jours.

## 3. Créer le client OAuth

Ce sont les identifiants que le serveur de Frigolo présente à Google.

1. Ouvre la page **Clients**, puis clique sur **Create client** (créer un client).
2. Dans **Application type** (type d'application), choisis **Web application** (application Web).
3. Donne-lui un nom. Il n'apparaît que dans la console.
4. Sous **Authorized redirect URIs** (adresses de retour autorisées), clique sur **Add URI** (ajouter
   une adresse) et saisis :

   ```
   http://localhost:5173/api/auth/callback/google
   ```

   Laisse vide **Authorized JavaScript origins** : Frigolo n'en a pas besoin.
5. Valide. Une fenêtre affiche le **Client ID** (identifiant) et le **Client secret** (secret). Copie
   le secret tout de suite. Si tu le perds, crées-en un nouveau.

L'adresse de retour doit être exacte : `http` ou `https`, majuscules, pas de « / » à la fin. Sinon,
Google affiche l'erreur `redirect_uri_mismatch`. Si Google refuse l'adresse juste après que tu l'as
ajoutée, attends quelques minutes.

## 4. Remplir `backend/.env`

Il faut d'abord Docker lancé et le projet installé : voir les
[prérequis](../README.md#prérequis) et l'[installation](../README.md#installation).

**Le secret ne se colle jamais dans une discussion, une issue ni un commit.** Sa seule place est
`backend/.env`, que Git ignore.

1. Lance `npm run dev` une première fois : il crée `backend/.env` et remplit tout, sauf Google.
2. Ouvre `backend/.env` et remplace les deux valeurs `a-configurer` :

   | Variable | Valeur |
   | --- | --- |
   | `GOOGLE_CLIENT_ID` | Le **Client ID** |
   | `GOOGLE_CLIENT_SECRET` | Le **Client secret** |

   Laisse les autres valeurs telles quelles.
3. Arrête `npm run dev` avec `Ctrl+C`, puis relance-le.
4. Ouvre `http://localhost:5173` et clique sur « Continuer avec Google ».

### Si ça ne marche pas

- « La connexion avec Google n'a pas abouti » : vérifie le **Client ID**, le **Client secret** et
  `APP_URL`, puis relance le serveur.
- « Il faut du réseau » alors que tu en as : vérifie que le serveur tourne et que l'adresse ouverte est
  exactement celle d'`APP_URL`.
- Une erreur sur la page de Google : vérifie le **Client ID** et l'adresse de retour.

## 5. Essayer sur un iPhone

Cet essai a réussi avant la synchro (résultat dans
[l'ADR 0005](adr/0005-serveur-node-et-synchro-maison.md)). Refais-le si la connexion change. Google
exige une adresse en HTTPS (sauf pour `localhost`) : un tunnel Cloudflare temporaire en donne une vers ton PC, sans compte.

### Préparer

1. Installe `cloudflared` en suivant la
   [page officielle](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
2. Lance le tunnel et laisse-le ouvert :

   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```

   Il affiche une adresse `https://….trycloudflare.com`. Elle change à chaque lancement et cesse de
   marcher quand la commande s'arrête. Tant qu'il tourne, toute personne qui a l'adresse atteint ton
   PC.
3. Dans `backend/.env`, mets cette adresse dans `APP_URL`, sans « / » à la fin.
4. Chez Google, dans ton client, ajoute une seconde adresse de retour : l'adresse du tunnel suivie de
   `/api/auth/callback/google`, puis enregistre.
5. Arrête `npm run dev` s'il tourne. Puis, dans un autre terminal que le tunnel :

   ```bash
   npm run db:start
   npm start
   ```

Garde le PC et le tunnel allumés pendant tout l'essai. Si tu relances le tunnel, arrête `npm start`,
refais les étapes 3 à 5 avec la nouvelle adresse, puis supprime l'icône sur l'iPhone et réinstalle
l'app.

### Vérifier sur l'iPhone

- [ ] Dans Safari, ouvrir l'adresse du tunnel et installer l'app sur l'écran d'accueil.
- [ ] Depuis l'app installée, se connecter avec Google. **Attendu :** retour dans l'app installée,
  connecté.
- [ ] Fermer l'app, la rouvrir. **Attendu :** toujours connecté.
- [ ] Passer en mode avion, fermer, rouvrir. **Attendu :** l'app s'ouvre.
- [ ] Remettre le réseau, se déconnecter, lancer la connexion, puis fermer la page de Google sans aller
  au bout. **Attendu :** l'app installée reste utilisable, on peut relancer la connexion.
- [ ] Une fois connecté, tourner le téléphone en paysage. **Attendu :** l'en-tête (« Mes listes », « Mon
  compte ») n'est pas caché par l'encoche.
- [ ] En mode avion, ouvrir l'app par son icône, ouvrir une liste, ajouter et cocher des articles.
  **Attendu :** tout marche, et les articles sont toujours là après avoir fermé et rouvert l'app.
- [ ] Toucher « Nouvel article » : le clavier s'ouvre. **Attendu :** la barre d'ajout reste visible au-dessus
  du clavier.
- [ ] Ajouter plusieurs articles à la suite. **Attendu :** le clavier reste ouvert après chaque ajout.
- [ ] Cocher vite deux articles différents. **Attendu :** ces deux-là sont cochés, aucun autre.
- [ ] Toucher ✎, puis « Supprimer ». **Attendu :** l'article part, et lui seul.
- [ ] Avec VoiceOver, toucher la case d'un article puis l'activer. **Attendu :** son nom et son état sont
  annoncés, et il se coche.
- [ ] Noter la version d'iOS et le résultat dans
  [l'ADR 0005](adr/0005-serveur-node-et-synchro-maison.md).

**Si le retour se fait dans Safari ou si la session est perdue :** il faudra remplacer Google par un code
reçu par email (plugin `email-otp` de Better Auth), après avoir choisi le service d'envoi.

### Après l'essai

Arrête le tunnel et le serveur, puis **remets `APP_URL=http://localhost:5173`** dans `backend/.env`.
Sinon, la connexion ne marche plus sur ton PC. Retire aussi de ton client Google l'adresse de retour du
tunnel : cette adresse ne t'appartient plus.

Ce tunnel gratuit ne laisse pas passer les flux SSE : les changements d'un autre appareil n'arrivent pas en
direct, mais à la réouverture de l'app ou au bout de 5 minutes. Pour essayer le direct sur iPhone, il faudra
un autre moyen.
