# Documentation

| Document | Contenu |
|---|---|
| [Architecture](architecture.md) | Diagrammes de l'architecture livrée, des échanges entre services et de l'architecture cible |
| [User stories](user-stories.md) | Fonctionnalités du point de vue des utilisateurs, avec critères d'acceptation et état |
| [Plan d'implémentation](implementation-plan.md) | Ordre de réalisation, responsables, reste à faire, étapes conçues pour la suite |
| [ADR](adr/) | Décisions d'architecture (voir ci-dessous) |

## Spécifications d'API (OpenAPI)

| Service | Spécification |
|---|---|
| auth | [`backend/openapi.auth.yaml`](../backend/openapi.auth.yaml) |
| community | générée par le code : `GET /openapi.json` sur le service (`npm run openapi:community` dans `backend/`) |
| messaging | [`backend/openapi.messaging.yaml`](../backend/openapi.messaging.yaml) |
| realtime (WebSocket) | protocole décrit dans l'[ADR 010](adr/010-websocket-realtime.md) et dans `backend/src/realtime/protocol.ts` |
| social | [`backend/openapi.social.yaml`](../backend/openapi.social.yaml) |

## Décisions d'architecture (ADR)

| # | Décision |
|---|---|
| [001](adr/001-social-module.md) | Architecture du service social (amis et statuts) |
| [002](adr/002-microservices-database-per-service.md) | Découpage en microservices, une base par service |
| [003](adr/003-jwt-rs256-jwks.md) | JWT RS256 vérifiés localement (JWKS), refresh tokens tournants |
| [004](adr/004-postgresql-then-wide-column-for-messages.md) | PostgreSQL partout, messages vers ScyllaDB à grande échelle |
| [005](adr/005-nginx-api-gateway.md) | nginx comme API Gateway |
| [006](adr/006-uuidv7-cursor-pagination.md) | Identifiants UUIDv7 et pagination par curseur |
| [007](adr/007-observability.md) | Logs JSON corrélés, métriques Prometheus, alertes |
| [008](adr/008-migration-containers.md) | Migrations SQL lancées par un conteneur dédié |
| [009](adr/009-polling-before-websocket.md) | Polling en attendant le service temps réel (WebSocket) (remplacé par 010) |
| [010](adr/010-websocket-realtime.md) | Mises à jour en direct par WebSocket (service realtime, Redis pub/sub) |
