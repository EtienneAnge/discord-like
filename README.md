# Discord-like web app

A community messaging app: communities, text channels, live messages, friends and statuses. Vue 3 front-end, Node.js microservices, PostgreSQL and Redis.

## Start

Needs Docker, Node.js (22.18+ or 24.12+) and OpenSSL.

```bash
cd backend && npm install && npm run keys:auth && cd ..   # first time only: creates the JWT signing key
docker compose up --build
```

| Address | What it is |
|---|---|
| http://localhost:5173 | Application |
| http://localhost:8080 | API gateway |
| http://localhost:9090 | Prometheus |

- **Google sign-in** (optional): copy `.env.example` to `.env` and fill in the two values before starting. See the [auth service](docs/services/auth.md#connexion-google).
- **A database is missing** (Postgres volume older than a service): run `docker compose down -v` once. This deletes local data.

## Develop

- **Front-end** with hot reload: see [`frontend/README.md`](frontend/README.md).
- **Back-end**: each service can run without Docker, see its page in [`docs/services/`](docs/architecture.md#services).
- **Tests**: `npm test` in `backend/`, `npm run test:unit` in `frontend/`.

## Documentation


| Document | Content |
|---|---|
| [Architecture](docs/architecture.md) | Diagrams of the delivered architecture, of the exchanges between services and of the target architecture |
| [Services](docs/architecture.md#services) | One page per service: [auth](docs/services/auth.md), [community](docs/services/community.md), [messaging](docs/services/messaging.md), [social](docs/services/social.md), [realtime](docs/services/realtime.md), plus [observability](docs/services/observability.md) |
| [User stories](docs/user-stories.md) | Features from the users' point of view, with acceptance criteria and status |
| [Implementation plan](docs/implementation-plan.md) | Order of work, owners, steps designed for later |

### API specifications (OpenAPI)

| Service | Specification |
|---|---|
| auth | [`backend/openapi.auth.yaml`](backend/openapi.auth.yaml) |
| community | generated from the code: http://localhost:3001/docs (Swagger UI) or `GET /openapi.json` on the service (`npm run openapi:community` in `backend/`) |
| messaging | [`backend/openapi.messaging.yaml`](backend/openapi.messaging.yaml) |
| realtime (WebSocket) | protocol described in [ADR 010](docs/adr/010-websocket-realtime.md) and in `backend/src/realtime/protocol.ts` |
| social | [`backend/openapi.social.yaml`](backend/openapi.social.yaml) |

To view a YAML file as a page, paste it into https://editor.swagger.io or use the *OpenAPI (Swagger) Editor* extension for VS Code (`42Crunch.vscode-openapi`).

### Architecture decisions (ADR)

| # | Decision |
|---|---|
| [001](docs/adr/001-social-module.md) | Architecture of the social service (friends and statuses) |
| [002](docs/adr/002-microservices-database-per-service.md) | Split into microservices, one database per service |
| [003](docs/adr/003-jwt-rs256-jwks.md) | RS256 JWTs checked locally (JWKS), rotating refresh tokens |
| [004](docs/adr/004-postgresql-then-wide-column-for-messages.md) | PostgreSQL everywhere, messages moved to ScyllaDB at large scale |
| [005](docs/adr/005-nginx-api-gateway.md) | nginx as the API gateway |
| [006](docs/adr/006-uuidv7-cursor-pagination.md) | UUIDv7 identifiers and cursor pagination |
| [007](docs/adr/007-observability.md) | Correlated JSON logs, Prometheus metrics, alerts |
| [008](docs/adr/008-migration-containers.md) | SQL migrations run by a dedicated container |
| [009](docs/adr/009-polling-before-websocket.md) | Polling until the real-time service (WebSocket) is ready (replaced by 010) |
| [010](docs/adr/010-websocket-realtime.md) | Live updates over WebSocket (realtime service, Redis pub/sub) |

### Designed, not built (RFC)

| # | Feature |
|---|---|
| [001](docs/rfc/001-roles.md) | Administrator role |
| [002](docs/rfc/002-direct-messages.md) | Direct messages |
| [003](docs/rfc/003-attachments.md) | Images and files |
| [004](docs/rfc/004-search.md) | Message search |
