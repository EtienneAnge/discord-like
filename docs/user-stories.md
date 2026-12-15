# User stories

**Produit** : une messagerie communautaire. Des groupes d'amis, de joueurs ou d'étudiants créent une communauté, y invitent des membres par un code, et discutent dans des salons textuels.

**Utilisateurs** : un **visiteur** (pas encore connecté), un **membre** (fait partie d'une communauté), un **propriétaire** (a créé la communauté).

**État** : ✅ livré · 🚧 en cours · 📐 conçu, non développé (voir les ADR et RFC cités)

## 1. Compte

| # | User story | Critères d'acceptation | État |
|---|---|---|---|
| US-01 | En tant que visiteur, je veux **créer un compte** avec un pseudo, un e-mail et un mot de passe, afin d'utiliser l'application. | Pseudo de 3 à 32 caractères, mot de passe d'au moins 8 caractères, e-mail unique (`409` sinon). Le mot de passe n'est jamais stocké en clair. | ✅ |
| US-02 | En tant que visiteur, je veux **me connecter**, afin de retrouver mes communautés. | Mauvais identifiants : même message que l'e-mail existe ou non. Plus de 5 essais par minute pour un e-mail : `429`. | ✅ |
| US-03 | En tant que visiteur, je veux **me connecter avec Google**, afin de ne pas créer de mot de passe. | Optionnel selon la configuration ; flux OAuth avec PKCE. | ✅ |
| US-04 | En tant que membre, je veux **rester connecté** sans ressaisir mon mot de passe, et **me déconnecter**. | Token d'accès renouvelé automatiquement ; la déconnexion révoque la session côté serveur. | ✅ |
| US-05 | En tant que membre, je veux **modifier mon pseudo et mon avatar**. | Avatar par URL `https` ; changements visibles par les autres membres. | ✅ |

## 2. Communautés

| # | User story | Critères d'acceptation | État |
|---|---|---|---|
| US-10 | En tant que membre, je veux **créer une communauté**, afin d'y réunir un groupe. | Nom de 1 à 100 caractères ; j'en deviens propriétaire et membre ; un code d'invitation est généré. | ✅ |
| US-11 | En tant que membre, je veux **rejoindre une communauté avec un code d'invitation**. | Code invalide : message d'erreur. Rejoindre deux fois ne crée pas de doublon. | ✅ |
| US-12 | En tant que membre, je veux **voir et copier le code d'invitation**, afin d'inviter quelqu'un. | Bouton « Copier » dans la colonne des salons. | ✅ |
| US-13 | En tant que membre, je veux **quitter une communauté**. | Confirmation demandée ; le propriétaire ne peut pas quitter (il supprime la communauté). | ✅ |
| US-14 | En tant que propriétaire, je veux **renommer ou supprimer ma communauté**. | Réservé au propriétaire (`403` sinon) ; la suppression demande une confirmation et supprime les salons. | ✅ |
| US-15 | En tant que membre, je veux **voir la liste des membres** et qui est en ligne. | Groupés en « En ligne » / « Hors ligne » d'après le service social. | ✅ |
| US-16 | En tant que propriétaire, je veux **nommer des administrateurs** qui gèrent les salons avec moi. | Rôles propriétaire / administrateur / membre ([RFC 001](rfc/001-roles.md)). | 📐 |

## 3. Salons

| # | User story | Critères d'acceptation | État |
|---|---|---|---|
| US-20 | En tant que membre, je veux **voir les salons** d'une communauté et en ouvrir un. | Un non-membre reçoit `404` (on ne révèle pas l'existence). | ✅ |
| US-21 | En tant que propriétaire, je veux **créer, renommer et supprimer des salons**. | Réservé au propriétaire ; suppression confirmée, puis retour à la liste. | ✅ |

## 4. Messages

| # | User story | Critères d'acceptation | État |
|---|---|---|---|
| US-30 | En tant que membre, je veux **envoyer un message** dans un salon. | 1 à 4 000 caractères ; Entrée envoie, Maj+Entrée va à la ligne ; un non-membre reçoit `404`. | ✅ |
| US-31 | En tant que membre, je veux **lire l'historique** d'un salon, en remontant vers les plus anciens. | Pages de 50, pagination par curseur ([ADR 006](adr/006-uuidv7-cursor-pagination.md)). | ✅ |
| US-32 | En tant qu'auteur, je veux **modifier ou supprimer mon message**. | Réservé à l'auteur (`403` sinon) ; mention « (modifié) » ; un message supprimé disparaît pour tous. | ✅ |
| US-33 | En tant que membre, je veux **voir les nouveaux messages sans recharger la page**. | En direct par WebSocket, y compris modifications et suppressions ; messages manqués rattrapés après une coupure ; « Reconnexion… » affiché pendant la coupure ([ADR 010](adr/010-websocket-realtime.md)). | ✅ |
| US-34 | En tant que membre, je veux voir les messages **instantanément** et savoir **qui est en train d'écrire**. | Messages instantanés : livrés avec US-33 ([ADR 010](adr/010-websocket-realtime.md)). « En train d'écrire » : événement éphémère sur la même connexion, jamais stocké ([ADR 009](adr/009-polling-before-websocket.md)). | 📐 |
| US-35 | En tant que membre, je veux **envoyer des messages privés** à un ami. | Conversation à deux, hors communauté ([RFC 002](rfc/002-direct-messages.md)). | 📐 |
| US-36 | En tant que membre, je veux **envoyer des images et des fichiers**. | Stockage objet (S3), lien signé, taille maximale ([RFC 003](rfc/003-attachments.md)). | 📐 |
| US-37 | En tant que membre, je veux **rechercher** dans les messages d'un salon. | PostgreSQL d'abord, puis un index de recherche alimenté par les événements `message.*` ([RFC 004](rfc/004-search.md)). | 📐 |

## 5. Amis et statut

| # | User story | Critères d'acceptation | État |
|---|---|---|---|
| US-40 | En tant que membre, je veux **envoyer une demande d'ami** à un autre membre. | Pas de doublon ni de demande à soi-même ([ADR 001](adr/001-social-module.md)). | ✅ |
| US-41 | En tant que membre, je veux **accepter, refuser ou annuler** une demande, et **retirer un ami**. | Seul le destinataire accepte ou refuse ; seul l'émetteur annule. | ✅ |
| US-42 | En tant que membre, je veux **indiquer mon statut** (en ligne, absent, ne pas déranger). | Statut visible par les autres membres. | ✅ |

## 6. Interface

| # | User story | Critères d'acceptation | État |
|---|---|---|---|
| US-50 | En tant qu'utilisateur, je veux **choisir un thème clair, sombre ou celui du système**. | Choix mémorisé ; aucun flash au chargement. | ✅ |
| US-51 | En tant qu'utilisateur sur **téléphone**, je veux utiliser toute l'application. | Sous 600 px : liste des salons, puis salon en plein écran avec un bouton retour. | ✅ |
| US-52 | En tant qu'utilisateur au **clavier ou avec un lecteur d'écran**, je veux pouvoir tout faire. | Boutons nommés (ARIA), focus visible, erreurs annoncées (`role="alert"`). | ✅ |
| US-53 | En tant qu'utilisateur, je veux un **message clair** si une page, une communauté ou un salon n'existe pas ou m'est inaccessible. | Page 404 et états « introuvable » avec un lien de retour. | ✅ |
| US-54 | En tant qu'utilisateur, je veux que l'application **ne plante pas** si un service répond mal. | Message d'erreur affiché, saisie conservée, « Service indisponible » si le réseau échoue. | ✅ |
