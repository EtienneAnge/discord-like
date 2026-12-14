# ADR 001 : Architecture du microservice Social (Amis et Statuts Utilisateurs)

* **Statut :** Accepté (mis à jour suite à l'intégration Auth RS256 et PostgreSQL)
* **Date :** 2026-12-03 (révisé le 2026-12-13)
* **Auteur :** Mathis Declosmesnil

## 1. Contexte
L'application de messagerie communautaire est découpée en microservices Node.js / Express / TypeScript (`backend/`). Deux fonctionnalités essentielles doivent être livrées de manière autonome, testée et exploitable en production :
* la gestion des amis (demandes, acceptation/refus/annulation, liste et suppression) ;
* la gestion du statut de profil (`ONLINE`, `IDLE`, `DND`, `OFFLINE` + texte personnalisé jusqu'à 128 caractères).

## 2. Décisions d'architecture

### 2.1 Microservice autonome (*Database-per-Service*)
* Le service vit dans `backend/src/social/` et expose son API sur le port `3004` (intégré dans `docker-compose.yml` avec un job de migration dédié `social-migrate`).
* Il dispose de sa propre base logique PostgreSQL 18 (`social`, initialisée via `docker/postgres/init/04-social.sql`) et de ses propres migrations SQL (`backend/migrations/social/` avec `node-pg-migrate`).
* Aucune jointure SQL directe n'est effectuée sur la base `auth` : le service Social ne manipule que des identifiants `user_id` afin de préserver le découplage entre services.

### 2.2 Architecture en couches et Pattern Repository (`ISocialRepository`)
* **Domaine (`social.service.ts`, `social.types.ts`, `social.errors.ts`)** : contient toutes les règles métier, sans dépendance à Express ni à PostgreSQL.
* **Contrat de persistance (`ISocialRepository` dans `social.repository.ts`)** :
  * `PostgresSocialRepository` : requêtes SQL paramétrées en dev/prod.
  * `InMemorySocialRepository` : exécution rapide et déterministe des tests unitaires et HTTP sans base externe.
* **Transport HTTP (`social.router.ts`, `social.schemas.ts`, `app.ts`)** : validation Zod, injection de dépendances via `createApp(deps)`, logs structurés `pino` (avec masquage du header `Authorization`), erreurs normalisées **RFC 7807** (`application/problem+json`), sondes `/health` (liveness) et `/ready` (readiness avec `SELECT 1`), et *graceful shutdown* (`SIGTERM`/`SIGINT`).

### 2.3 Authentification stateless par JWT RS256 (JWKS)
* Toutes les routes `/friends` et `/status` réutilisent le middleware partagé `verifyJwt` (`backend/src/middlewares/verifyJwt.ts`).
* Les clés publiques sont récupérées sur `GET /auth/.well-known/jwks.json` et mises en cache localement : la validation est donc *stateless* et n'impose pas d'appel synchrone au service Auth sur chaque requête.

### 2.4 Intégrité des données au niveau SQL
* **`friendships`** : les paires d'utilisateurs sont stockées en ordre canonique (`CHECK (user_a_id < user_b_id)`) avec `UNIQUE (user_a_id, user_b_id)` + index sur `user_b_id`, empêchant tout doublon symétrique `(A, B)` / `(B, A)`.
* **`friend_requests`** : `CHECK (requester_id <> addressee_id)` et index unique partiel sur `(LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id)) WHERE status = 'PENDING'` pour empêcher les demandes doubles ou croisées même sous concurrence (`23505` traduit en `409 Conflict`).
* **`user_statuses`** : `UPSERT` atomique (`ON CONFLICT (user_id) DO UPDATE`) et lecture groupée (`WHERE user_id = ANY($1::text[])`) pour éviter les requêtes N+1 lors de l'affichage de la liste d'amis ou des membres.

## 3. Règles métier
* Impossible de s'ajouter ou de se supprimer soi-même (`400 Bad Request`).
* Impossible d'envoyer une demande en double, croisée, ou à un utilisateur déjà ami (`409 Conflict`).
* Seul le destinataire peut accepter ou refuser une demande ; seul l'émetteur peut l'annuler (`403 Forbidden`).
* Une demande déjà résolue (`ACCEPTED` / `DECLINED`) ne peut plus être modifiée (`409 Conflict`).
* Statut par défaut : `OFFLINE`, message personnalisé trimmé et limité à 128 caractères (chaîne vide convertie en `null`).

## 4. Évolution à grande échelle (Design hors MVP)
Si le nombre d'utilisateurs actifs augmente fortement :
1. **Scaling horizontal du service Social** : le service étant totalement *stateless*, plusieurs instances peuvent être déployées derrière un load balancer sans affinité de session.
2. **Séparation présence temps réel vs données durables** :
   * Les amitiés et le statut personnalisé durable restent dans PostgreSQL (avec *read replicas* pour les lectures fréquentes de listes d'amis).
   * La **présence temps réel** (`ONLINE`/`IDLE` automatique via WebSocket) migre vers **Redis avec TTL** (clé `presence:<userId>` rafraîchie par *heartbeat* toutes les 30 s) afin d'absorber un fort débit d'écritures sans saturer PostgreSQL.
3. **Diffusion temps réel aux amis** : publication des changements de statut sur un bus **Redis Pub/Sub** (ou NATS) consommé par les serveurs WebSocket, qui poussent la mise à jour uniquement aux amis actuellement connectés.
4. **Résilience** : cache local des clés JWKS avec *fallback* contrôlé (`503` si indisponible), limitation du batch `GET /status?userIds=...` à 100 IDs maximum pour borner la latence p99.
