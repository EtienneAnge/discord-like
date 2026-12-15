# ADR 002 : Découpage en microservices, une base de données par service

* **Statut :** Accepté
* **Date :** 2026-12-14

## 1. Contexte
L'application doit rester disponible et tenir la charge si le nombre d'utilisateurs augmente fortement. Les fonctionnalités n'ont pas toutes le même profil de charge :

* l'**authentification** est peu sollicitée mais manipule des données sensibles (mots de passe, tokens) ;
* les **communautés et salons** changent rarement mais sont lus à chaque navigation ;
* les **messages** représentent l'essentiel des lectures et écritures, et leur volume croît sans limite ;
* le **temps réel** garde des connexions ouvertes : il dépend du nombre d'utilisateurs connectés, pas du nombre de requêtes.

## 2. Décision
Le backend est découpé en services indépendants, chacun avec son conteneur, son port et **sa propre base PostgreSQL** :

| Service | Port | Base | Responsabilité |
|---|---|---|---|
| auth | 3003 | `auth` | comptes, connexion, JWT, profils |
| community | 3001 | `community` | communautés, invitations, membres, salons |
| messaging | 3002 | `messaging` | messages et historique |
| social | 3004 | `social` | amis et statuts ([ADR 001](001-social-module.md)) |
| realtime | 3005 | aucune (Redis pub/sub, sans stockage) | WebSocket ([ADR 010](010-websocket-realtime.md)) |

Règles :
* Un service ne lit **jamais** la base d'un autre. Les tables ne contiennent que des identifiants d'utilisateurs ou de salons, sans clé étrangère vers une autre base.
* Chaque base a son propre rôle PostgreSQL (`docker/postgres/init/*.sql`) : un service n'a pas les droits sur les autres bases.
* Un service qui a besoin d'une information appartenant à un autre la lui demande par **REST** (ex. messaging demande à community si l'utilisateur est membre d'un salon) ou réagit à ses **événements**.
* Les salons restent dans community, et non dans messaging : leurs droits d'accès dépendent de l'appartenance à la communauté.
* Le code des services partage un seul dépôt et une seule image Docker (`backend/`), avec un point d'entrée par service (`dist/<service>/index.js`). Le code commun (middleware JWT, observabilité) est dans `backend/src/middlewares` et `backend/src/observability`.

## 3. Alternatives écartées
* **Monolithe modulaire** : plus simple à développer et à déployer, mais tout monte en charge ensemble. Une surcharge de messages ralentirait la connexion, et une panne emporterait toute l'application.
* **Base partagée entre services** : jointures faciles, mais couplage fort. Un changement de schéma dans une table casse les autres services, et la base de messages ne pourrait pas changer de technologie ([ADR 004](004-postgresql-then-wide-column-for-messages.md)).
* **Un dépôt et une image par service** : isolation maximale, mais trop de duplication (configuration, outillage, middlewares) pour une équipe de quatre.

## 4. Conséquences
**Positives**
* Chaque service monte en charge seul : plusieurs instances de messaging sans toucher à auth.
* Une panne reste locale : si social tombe, on peut toujours envoyer des messages.
* La base des messages peut migrer vers une autre technologie sans impact sur les autres services.
* Chaque membre de l'équipe possède un service et ses données.

**Négatives**
* Pas de jointure ni de transaction entre services. Exemple : supprimer une communauté ne supprime pas encore ses messages dans messaging (à traiter par un événement `channel.deleted`).
* Un appel réseau en plus pour certaines requêtes (messaging → community), avec un timeout de 2 s et une réponse `503` si community ne répond pas.
* Plus de conteneurs à lancer et à surveiller : d'où la gateway ([ADR 005](005-nginx-api-gateway.md)) et l'observabilité commune ([ADR 007](007-observability.md)).
