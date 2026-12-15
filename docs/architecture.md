# Architecture

Ce document décrit l'architecture **livrée** (ce qui tourne avec `docker compose up`) puis l'architecture **cible** (conçue, pas encore développée) pour tenir une forte croissance du nombre d'utilisateurs. Les choix sont justifiés dans les [ADR](adr/).

## 1. Vue d'ensemble (livré)

```mermaid
flowchart LR
  user([Navigateur<br/>Vue 3 + Vite])

  subgraph docker[docker compose]
    gw[API Gateway<br/>nginx :8080]

    subgraph services[Microservices Node.js / Express]
      auth[auth :3003<br/>comptes, JWT, profils]
      community[community :3001<br/>communautés, membres, salons]
      messaging[messaging :3002<br/>messages]
      social[social :3004<br/>amis, statuts]
      realtime[realtime :3005<br/>WebSocket]
    end

    redis[(Redis<br/>pub/sub)]

    subgraph pg[PostgreSQL 18 - une base par service]
      dbauth[(auth)]
      dbcommunity[(community)]
      dbmessaging[(messaging)]
      dbsocial[(social)]
    end
  end

  user -- HTTPS / JSON --> gw
  gw -- /auth, /users --> auth
  gw -- /communities, /channels --> community
  gw -- /channels/:id/messages --> messaging
  gw -- /friends, /status --> social
  gw -- "/ws (WebSocket)" --> realtime

  auth --> dbauth
  community --> dbcommunity
  messaging --> dbmessaging
  social --> dbsocial

  messaging -. "REST : l'utilisateur est-il membre du salon ?" .-> community
  realtime -. "REST : membre du salon ?" .-> community
  messaging -- "publie message.*" --> redis
  redis -- "salons écoutés" --> realtime
  community -. "JWKS (clés publiques, mises en cache)" .-> auth
  messaging -. JWKS .-> auth
  social -. JWKS .-> auth
  realtime -. JWKS .-> auth
```

Prometheus (non représenté ici) lit `/metrics` sur chaque service : voir la section 3.

### Services

Chaque service a sa page : lancement sans Docker, routes, règles et configuration.

| Service | Rôle | Données possédées |
|---|---|---|
| [**auth**](services/auth.md) | Inscription, connexion (e-mail ou Google), émission des JWT, rotation des refresh tokens, profils | `users`, `refresh_tokens` |
| [**community**](services/community.md) | Communautés, codes d'invitation, membres, salons textuels, règles de permission (propriétaire / membre) | `communities`, `community_members`, `channels` |
| [**messaging**](services/messaging.md) | Envoi, modification, suppression, historique paginé des messages | `messages` |
| [**social**](services/social.md) | Demandes d'amis, amitiés, statut de présence | `friend_requests`, `friendships`, `user_statuses` |
| [**realtime**](services/realtime.md) | Connexions WebSocket : transmet aux navigateurs abonnés les messages envoyés, modifiés et supprimés | aucune |

### Infrastructure

| Composant | Rôle | Données possédées |
|---|---|---|
| **Gateway (nginx)** | Point d'entrée unique, routage par préfixe d'URL, identifiant de corrélation `X-Request-Id`, log d'accès JSON ([ADR 005](adr/005-nginx-api-gateway.md)) | aucune |
| **Redis** | Pub/sub entre messaging et les instances de realtime, sans stockage | aucune |
| [**Prometheus**](services/observability.md#prometheus) | Collecte des métriques de chaque service, règles d'alerte | séries temporelles |

Chaque service a son conteneur de migration (`*-migrate`) qui met son schéma à jour avant son démarrage ([ADR 008](adr/008-migration-containers.md)).

## 2. Communication entre services

```mermaid
sequenceDiagram
  autonumber
  participant F as Front
  participant G as Gateway
  participant A as auth
  participant M as messaging
  participant C as community

  F->>G: POST /auth/login {email, password}
  G->>A: (transmis)
  A-->>F: access token JWT RS256 (5 min) + refresh token (30 j)

  Note over M,C: Au démarrage puis en cache :<br/>GET /auth/.well-known/jwks.json

  F->>G: POST /channels/42/messages (Bearer JWT)
  G->>M: (transmis + X-Request-Id)
  M->>M: vérifie la signature du JWT localement (clé publique)
  M->>C: GET /channels/42 (même JWT, timeout 2 s)
  alt membre de la communauté
    C-->>M: 200
    M->>M: INSERT messages
    M-->>F: 201 message
  else pas membre ou salon inexistant
    C-->>M: 404
    M-->>F: 404 Channel not found
  else community injoignable
    M-->>F: 503 Community service unavailable
  end
```

Trois modes de communication, choisis selon le besoin ([ADR 002](adr/002-microservices-database-per-service.md), [ADR 003](adr/003-jwt-rs256-jwks.md)) :

- **JWT vérifié localement** : aucun service n'appelle auth pour authentifier une requête.
- **REST synchrone** quand une réponse est nécessaire tout de suite (messaging demande à community si l'utilisateur est membre du salon).
- **Événements** quand un service se contente d'informer (`message.created`, `message.updated`, `message.deleted`, publiés par messaging dans Redis après l'écriture en base, voir `backend/src/messaging/events.ts`). Le service realtime les transmet aux navigateurs par WebSocket ; si Redis est en panne, messaging répond quand même et journalise l'événement. Séquence complète dans l'[ADR 010](adr/010-websocket-realtime.md).

## 3. Observabilité

```mermaid
flowchart LR
  req[Requête] --> gw[Gateway<br/>génère ou reprend X-Request-Id]
  gw --> svc[Service<br/>log JSON pino avec requestId]
  svc --> stdout[(stdout<br/>docker compose logs)]
  svc --> metrics[/metrics<br/>http_requests_total<br/>http_request_duration_seconds/]
  metrics --> prom[Prometheus]
  prom --> alerts{{Alertes<br/>ServiceDown, HighServerErrorRate,<br/>SlowRequests, RefreshTokenReused,<br/>LoginBruteForce}}
```

Utilisation (logs, métriques, Prometheus) : [observabilité](services/observability.md). Choix : [ADR 007](adr/007-observability.md).

## 4. Architecture cible (conçue, non développée)

Pour tenir une forte croissance, les éléments suivants s'ajoutent sans changer le découpage existant :

```mermaid
flowchart LR
  user([Navigateurs])
  lb[Load balancer<br/>TLS]

  subgraph gws[Gateways nginx x N]
    gw1[gateway]
  end

  subgraph stateless[Services sans état x N instances]
    auth[auth]
    community[community]
    messaging[messaging]
    social[social]
  end

  subgraph rt[Temps réel x N instances]
    ws[realtime<br/>WebSocket]
  end

  redis[(Redis<br/>pub/sub + présence + rate limit)]

  pgp[(PostgreSQL primaire<br/>auth, community, social)]
  pgr[(Réplicas en lecture)]
  scylla[(ScyllaDB / Cassandra<br/>messages partitionnés par salon)]

  user --> lb --> gw1
  user <-. WebSocket .-> lb
  lb <-. WebSocket .-> ws
  gw1 --> auth & community & messaging & social
  auth & community & social --> pgp
  pgp -- réplication --> pgr
  community & social -. lectures .-> pgr
  messaging --> scylla
  messaging -- "publie message.*" --> redis
  social -- "publie status.changed" --> redis
  redis -- "abonné aux salons ouverts" --> ws
  auth -- "compteurs de tentatives" --> redis
```

| Problème à l'échelle | Réponse prévue | Référence |
|---|---|---|
| Temps réel à très grande échelle | Instances de `realtime` derrière le load balancer (déjà sans affinité), Redis Cluster (pub/sub partitionné) ou NATS ; présence et « est en train d'écrire » | [ADR 010](adr/010-websocket-realtime.md), [ADR 009](adr/009-polling-before-websocket.md) |
| Volume d'écriture des messages | Base messages dédiée, partitionnée par salon (ScyllaDB/Cassandra) | [ADR 004](adr/004-postgresql-then-wide-column-for-messages.md) |
| Charge HTTP | Plusieurs instances de chaque service sans état derrière la gateway | [ADR 002](adr/002-microservices-database-per-service.md) |
| Disponibilité de la base | PostgreSQL primaire + réplicas, bascule automatique | [ADR 004](adr/004-postgresql-then-wide-column-for-messages.md) |
| Rate limiting partagé entre instances | Compteurs dans Redis au lieu de la mémoire du processus | [ADR 003](adr/003-jwt-rs256-jwks.md) |
