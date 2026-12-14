# Plan d'implémentation

Ordre de réalisation du projet : ce qui est livré, ce qui reste pour le MVP, puis les étapes conçues pour la suite. Chaque étape cite ses user stories ([user-stories.md](user-stories.md)) et ses décisions ([adr/](adr/)).

**État** : ✅ livré · 🚧 en cours · 📐 conçu, non développé

## Phase 1 : socle (MVP) ✅

| Étape | Contenu | Responsable | État |
|---|---|---|---|
| 1.1 | Découpage en services, image Docker commune, Docker Compose, une base par service | Etienne | ✅ [ADR 002](adr/002-microservices-database-per-service.md) |
| 1.2 | Migrations SQL versionnées et conteneurs `*-migrate` | Etienne | ✅ [ADR 008](adr/008-migration-containers.md) |
| 1.3 | Service auth : inscription, connexion, JWT RS256 + JWKS, refresh tokens, profils, Google | Lisa | ✅ [ADR 003](adr/003-jwt-rs256-jwks.md) · US-01 à 05 |
| 1.4 | Middleware `verifyJwt` partagé par tous les services | Lisa | ✅ |
| 1.5 | API Gateway nginx | Etienne | ✅ [ADR 005](adr/005-nginx-api-gateway.md) |
| 1.6 | Observabilité : logs JSON corrélés, `/health`, `/ready`, `/metrics`, Prometheus, alertes | Etienne | ✅ [ADR 007](adr/007-observability.md) |

## Phase 2 : fonctionnalités (MVP)

| Étape | Contenu | Responsable | Dépend de | État |
|---|---|---|---|---|
| 2.1 | Service community : communautés, invitations, membres, salons, OpenAPI | Etienne | 1.3, 1.4 | ✅ US-10 à 15, 20, 21 |
| 2.2 | Service social : amis, statuts | Mathis | 1.3, 1.4 | ✅ [ADR 001](adr/001-social-module.md) · US-40 à 42 |
| 2.3 | Service messaging : envoi, historique paginé, modification, suppression, contrôle d'appartenance auprès de community | Celia | 2.1 | 🚧 [spec](../backend/openapi.messaging.yaml) · US-30 à 32 |
| 2.4 | Front : connexion, profil, liste des membres, amis | Lisa | 1.3, 2.2 | ✅ |
| 2.5 | Front : communautés, salons, messages, thème, 404, mobile | Etienne | 2.1, 2.3 | ✅ US-33, 50 à 54 |
| 2.6 | Front : mise à jour des messages par polling | Etienne | 2.3 | ✅ [ADR 009](adr/009-polling-before-websocket.md) |

### Reste à faire avant la livraison (15/12, 20 h)

1. **Messaging** (Celia) : routes `GET`, `PATCH`, `DELETE` conformes à la spec, tests, puis branchement :
   * service et `messaging-migrate` dans `docker-compose.yml` ;
   * route de la gateway (`location ~ ^/channels/[^/]+/messages`) ;
   * bloc `messaging` dans `docker/prometheus/prometheus.yml`.
2. **Tests du service community** (Etienne) : routes, permissions propriétaire / membre, 404 pour un non-membre.
3. **Intégration continue** : workflow GitHub qui lance lint, type-check et tests du backend et du front à chaque pull request.
4. **Finitions front** : titre et `lang` de `index.html`, README du front, erreur de lint sur `Avatar.vue`.
5. **Vérification de bout en bout** : `docker compose up` sur une machine propre en suivant uniquement le README.

**Critère de fin du MVP** : deux utilisateurs créent un compte, l'un crée une communauté, l'autre la rejoint par le code, et ils échangent des messages dans un salon qui se mettent à jour sans recharger la page.

## Phase 3 : temps réel 📐

| Étape | Contenu | Dépend de |
|---|---|---|
| 3.1 | Redis dans Docker Compose ; messaging publie `message.*` sur `channel:<id>` (remplace la journalisation des événements) | 2.3 |
| 3.2 | Service `realtime` : WebSocket `/ws` authentifié par JWT, abonnement aux salons après vérification auprès de community | 3.1 |
| 3.3 | Gateway : passage des WebSocket (`Upgrade`) | 3.2 |
| 3.4 | Front : connexion WebSocket avec reconnexion progressive ; le polling ne sert plus qu'au rattrapage après reconnexion | 3.2 |
| 3.5 | Présence par heartbeat dans Redis, « est en train d'écrire » | 3.2 |

Détail : [ADR 009](adr/009-polling-before-websocket.md). Critère de fin : un message apparaît chez les autres membres en moins de 500 ms, avec deux instances de `realtime`.

## Phase 4 : montée en charge et disponibilité 📐

| Étape | Contenu | Référence |
|---|---|---|
| 4.1 | Plusieurs instances de chaque service sans état et de la gateway derrière un load balancer, sur Kubernetes (`Deployment`, sondes `/health` et `/ready`, migrations en `Job`) | [ADR 002](adr/002-microservices-database-per-service.md), [ADR 008](adr/008-migration-containers.md) |
| 4.2 | Rate limiting partagé (Redis) et `limit_req` à la gateway | [ADR 003](adr/003-jwt-rs256-jwks.md), [ADR 005](adr/005-nginx-api-gateway.md) |
| 4.3 | PostgreSQL : primaire + réplicas, bascule automatique, sauvegardes continues | [ADR 004](adr/004-postgresql-then-wide-column-for-messages.md) |
| 4.4 | Messages dans ScyllaDB, migration par double écriture | [ADR 004](adr/004-postgresql-then-wide-column-for-messages.md) |
| 4.5 | Alertmanager, Grafana, traces OpenTelemetry | [ADR 007](adr/007-observability.md) |
| 4.6 | Refresh token en cookie `HttpOnly`, rôles PostgreSQL séparés migration / service | [ADR 003](adr/003-jwt-rs256-jwks.md), [ADR 008](adr/008-migration-containers.md) |

## Phase 5 : fonctionnalités secondaires 📐

Par ordre de valeur pour les utilisateurs : rôles (administrateur), messages privés, images et fichiers (stockage objet), réactions et mentions, notifications, recherche, modération. Voir US-16 et US-34 à 37.
