# Discord like web app (Micro-service and frontend project)

## Documentation
The design documents are in [`docs/`](docs/README.md), written in French:

| Document | What it contains |
|---|---|
| [Architecture](docs/architecture.md) | Diagrams of the delivered and target architecture |
| [ADRs](docs/adr/) | Architecture decisions and why they were made |
| [User stories](docs/user-stories.md) | Features, acceptance criteria and status |
| [Implementation plan](docs/implementation-plan.md) | What is done, what is left, what is designed for later |

### How to read it
- **On GitHub**: open [`docs/README.md`](docs/README.md). GitHub renders the Markdown and the Mermaid diagrams, nothing to install.
- **Locally in VS Code**: open a `.md` file and press `Ctrl+Shift+V` (`Cmd+Shift+V` on macOS) for the preview. The diagrams need the *Markdown Preview Mermaid Support* extension (`bierner.markdown-mermaid`).

### API documentation (OpenAPI)
| Service | Specification | Interactive page |
|---|---|---|
| auth | [`backend/openapi.auth.yaml`](backend/openapi.auth.yaml) | see below |
| community | generated from the code | http://localhost:3001/docs (Swagger UI, with the stack running) |
| messaging | [`backend/openapi.messaging.yaml`](backend/openapi.messaging.yaml) | see below |
| real-time (WebSocket) | protocol in [ADR 010](docs/adr/010-websocket-realtime.md) and `backend/src/realtime/protocol.ts` | see [Real-time service](#real-time-service) |
| social | [`backend/openapi.social.yaml`](backend/openapi.social.yaml) | see below |

To browse a YAML specification as a page:
- paste the file into https://editor.swagger.io (rendered on the right);
- or, in VS Code, install the *OpenAPI (Swagger) Editor* extension (`42Crunch.vscode-openapi`), open the file and click the preview icon at the top right.

## Frontend
Vue 3 app: sign up and sign in (email or Google), profile, communities, text channels and messages, member list with status, friends, light and dark themes.

### Start
`docker compose up --build` also builds and serves the front-end at http://localhost:5173 (see [Run everything](#run-everything)).

To work on the front-end with hot reload, stop that container and start Vite instead. It needs Node.js 22.18+ or 24.12+.
```bash
docker compose stop front
cd frontend
npm install
npm run dev
```
Then open http://localhost:5173.

The app calls the API through the gateway (`http://localhost:8080`). To use another gateway address, set `VITE_API_URL`. To call a single service directly, set `VITE_AUTH_URL`, `VITE_COMMUNITY_URL`, `VITE_MESSAGING_URL` or `VITE_SOCIAL_URL`.
Other commands: `npm run build` (type check and production build), `npm run test:unit` (tests).


## Backend

### Architecture
The backend is split into services. Each service has its own database and runs in its own container.

| Service | Owner | Content | Why a separate service |
|---|---|---|---|
| **Auth / Users** | Lisa | Sign up, log in, JWT, profile | Sensitive data (passwords, tokens) kept apart. Own database |
| **Community** | Etienne | Communities, members, invites, channels, roles later | Membership and permission rules. Channels stay here because their rights depend on community membership |
| **Social** | Mathis | Friends, friend requests, profile status | Changes independently of accounts. Own database |
| **Messaging** | Celia | Send, edit and delete messages, paginated history | Biggest read/write load, must scale on its own. Its database can change later (Cassandra/ScyllaDB) without touching the rest |
| **Real-time (WebSocket)** | Celia | Push new, edited and deleted messages to the browsers. Online status and "is typing" are designed, not built | Keeps connections open (stateful), so it scales differently from the REST APIs. Redis pub/sub between instances |
| **API Gateway** | infra | nginx: routes `/auth`, `/users`, `/communities`, `/channels` (`/channels/:id/messages` to messaging), `/friends`, `/status`, `/ws` (WebSocket, to real-time) | One entry point for the frontend. Not a business service |

How services talk to each other:
- **JWT checked locally**: auth signs tokens with its private key, other services check them with its public key (`/auth/.well-known/jwks.json`). No call to auth per request.
- **REST** when a service needs an answer now (e.g. messaging asks community if a user can read a channel).
- **Events** (Redis pub/sub, later NATS) when a service only informs the others (e.g. `message.created`, published by messaging and pushed to the browsers by real-time).

### Run everything
```bash
cd backend && npm install && npm run keys:auth && cd ..
docker compose up --build
```
- Application: http://localhost:5173
- API gateway: http://localhost:8080, the address the front-end uses
- Direct access to a service, for development: Auth http://localhost:3003, Community http://localhost:3001, Messaging http://localhost:3002, Social http://localhost:3004, Real-time ws://localhost:3005/ws
- Prometheus: http://localhost:9090

For Google sign-in, copy `.env.example` to `.env` and fill in the two values before starting.

The databases are created on the first start of the Postgres volume (`docker/postgres/init`). If your volume is older than a service, run `docker compose down -v` once (this deletes local data).

### Community service
Communities, members, invite codes and text channels. Port 3001, database `community`.

Run it without Docker (needs Postgres and the auth service):
```bash
cd backend
cp .env.community.example .env.community
npm run db:migrate:community
npm run dev:community
```

All routes need `Authorization: Bearer <token>` from the auth service.

| Method | Route | What it does |
|---|---|---|
| `POST` | `/communities` | Create a community (you become owner and member) |
| `GET` | `/communities` | List my communities |
| `POST` | `/communities/join` | Join with `{"inviteCode": "..."}` |
| `GET` | `/communities/:id` | Get a community |
| `PATCH` | `/communities/:id` | Rename (owner only) |
| `DELETE` | `/communities/:id` | Delete with its channels (owner only) |
| `GET` | `/communities/:id/members` | List member ids |
| `POST` | `/communities/:id/leave` | Leave (not the owner) |
| `GET` / `POST` | `/communities/:id/channels` | List / create channels (create: owner only) |
| `GET` / `PATCH` / `DELETE` | `/channels/:id` | Get / rename / delete a channel (owner only to change) |

Rules:
- Not a member: `404`, so nobody learns that a community exists.
- Member but not owner: `403`.
- Names: 1 to 100 characters. Errors use the same format as auth (`application/problem+json`).
- `GET /health` (process up) and `GET /ready` (database reachable) for Docker and load balancers.

API docs: Swagger UI at http://localhost:3001/docs, spec at `/openapi.json`. `npm run openapi:community` writes `openapi.community.json`. The docs are generated from the zod schemas that also validate requests.

### Auth service
Needs PostgreSQL 18 with the `auth` database (`docker/postgres/init/02-auth.sql`).
```bash
cd backend
npm install
cp .env.auth.example .env.auth
npm run keys:auth
npm run db:migrate:auth
npm run dev:auth
```
Email sign up and sign in work out of the box. Google sign-in is optional. With Docker, set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in a `.env` file at the root of the repository and register the redirect URI `http://localhost:8080/auth/google/callback`. Without Docker, set them in `backend/.env.auth` and register `http://localhost:3003/auth/google/callback`. Then use the Google button on the login page of the front-end (`FRONT_URL`, default `http://localhost:5173`).

Sessions: sign in returns a short-lived JWT (`token`, 5 minutes) and an opaque `refresh_token` (30 days, stored hashed, usable once). `POST /auth/token` with `{"grant_type":"refresh_token","refresh_token":"..."}` returns a new pair. A refresh token used twice revokes the whole session. Sign out with `POST /auth/revoke` and `{"refresh_token":"..."}`; the JWT stays valid until it expires. Tune the lifetimes with `TOKEN_TTL_SECONDS` and `REFRESH_TOKEN_TTL_SECONDS`. Run `npm run db:migrate:auth` again after pulling to create the `refresh_tokens` table.

Rate limiting: `POST /auth/login` accepts 5 attempts per email per minute. Beyond that it answers `429` with a `Retry-After` header, even with the right password. The counters live in the memory of each instance. Tune it with `LOGIN_RATE_LIMIT` and `LOGIN_RATE_WINDOW_SECONDS`.

Profile (Bearer token required): `GET /users/me` returns your profile with your email, `PATCH /users/me` changes only the fields you send (JSON Merge Patch, `Content-Type: application/merge-patch+json`: `username` between 3 and 32 characters, `avatarUrl` an `https` URL or `null` to remove it), and `GET /users/:id` returns the public profile of another user (id, username, avatarUrl) without the email. The avatar is a URL: uploading image files is not implemented.

API contract: `backend/openapi.auth.yaml`.

Protecting a route in another service:
```ts
import { verifyJwt } from "./middlewares/verifyJwt.js";
router.get("/example", verifyJwt, (req, res) => res.json({ userId: res.locals.userId }));
```
Clients send `Authorization: Bearer <token>`. Defaults can be changed with `AUTH_JWKS_URL`, `JWT_ISSUER` and `JWT_AUDIENCE`.

### Social service
Needs PostgreSQL 18 with the `social` database (`docker/postgres/init/04-social.sql`) and the Auth service JWKS endpoint.
```bash
cd backend
npm install
cp .env.social.example .env.social
npm run db:migrate:social
npm run dev:social
```
Or start all services together with Docker Compose from the repository root (`docker compose up -d`).

Endpoints (port `3004`, also routed via the gateway at `http://localhost:8080`, Bearer JWT required except `/health`, `/ready` and `/metrics`):
- Friends: `GET /friends`, `DELETE /friends/:friendId`, `GET /friends/requests`, `POST /friends/requests`, `POST /friends/requests/:requestId/accept`, `POST /friends/requests/:requestId/decline`, `DELETE /friends/requests/:requestId`.
- Profile status: `GET /status/me`, `PUT /status/me`, `PATCH /status/me`, `GET /status/:userId`, `GET /status?userIds=id1,id2`.

API contract: `backend/openapi.social.yaml`. Architecture decision record: `docs/adr/001-social-module.md`.

### Messaging service
Messages of the text channels: send, edit, delete, paginated history. Port 3002, database `messaging`. Needs the auth service (JWKS) and the community service, which says who is a member of a channel.

Run it without Docker (needs Postgres, auth and community):
```bash
cd backend
cp .env.messaging.example .env.messaging
npm run db:migrate:messaging
npm run dev:messaging
```

All routes need `Authorization: Bearer <token>` from the auth service.

| Method | Route | What it does |
|---|---|---|
| `GET` | `/channels/:channelId/messages?limit=50&before=<id>` | Newest messages first. `limit` 1 to 100 (default 50). For the previous page, `before` = id of the oldest message you have |
| `POST` | `/channels/:channelId/messages` | Send `{"content": "..."}` (1 to 4000 characters) |
| `PATCH` | `/channels/:channelId/messages/:messageId` | Edit `{"content": "..."}` (author only) |
| `DELETE` | `/channels/:channelId/messages/:messageId` | Delete (author only) |

Rules:
- Not a member of the channel, or unknown channel: `404 Channel not found`, so nobody learns that a channel exists. Not the author: `403`. Community unreachable: `503`.
- After each change, messaging publishes an event (`message.created`, `message.updated`, `message.deleted`) to Redis for the real-time service. Without `REDIS_URL`, events are only logged (without the message content). A Redis failure never makes a request fail.
- `GET /health`, `GET /ready` (database reachable) and `GET /metrics`.

API contract: `backend/openapi.messaging.yaml`. Decisions: [ADR 004](docs/adr/004-postgresql-then-wide-column-for-messages.md) (database), [ADR 006](docs/adr/006-uuidv7-cursor-pagination.md) (ids and pagination), [ADR 010](docs/adr/010-websocket-realtime.md) (events).

### Real-time service
Pushes new, edited and deleted messages to the browsers over WebSocket. Port 3005, no database. Needs Redis, the auth service (JWKS) and the community service.

Run it without Docker (messaging must publish to the same Redis: uncomment `REDIS_URL` in `.env.messaging`):
```bash
docker compose up -d redis   # from the repository root
cd backend
cp .env.realtime.example .env.realtime
npm run dev:realtime
```

Protocol: JSON messages on `ws://localhost:8080/ws` (through the gateway).
1. Send `{"type":"auth","token":"<JWT>"}` within 5 seconds. The token never goes in the URL. Answer: `{"type":"ready","expiresAt":"..."}`.
2. Send `{"type":"subscribe","channelId":"<id>"}`. Answer: `{"type":"subscribed","channelId":"<id>"}` if you are a member, otherwise `{"type":"error","code":"channel_not_found","channelId":"<id>"}`.
3. Receive `message.created`, `message.updated` and `message.deleted`, with the same message format as the REST API.
4. Send a new `auth` message before the token expires, or the connection is closed with code `4001`.

After each (re)connection, reload the latest page with the REST API to get the messages sent while you were not subscribed. Full protocol, close codes and design: [ADR 010](docs/adr/010-websocket-realtime.md).

`GET /health`, `GET /ready` (Redis reachable) and `GET /metrics` (`realtime_connections`, `realtime_subscribed_channels`, `realtime_events_delivered_total`).

### Observability
Shared code in `backend/src/observability/`, used by every service.

**Logs**: one JSON line per event on stdout, one line per request (`info`, `warn` for 4xx, `error` for 5xx). Set the level with `LOG_LEVEL`.
```bash
docker compose logs -f auth community messaging social realtime gateway   # with Docker
npm run dev:auth | npx pino-pretty              # without Docker, readable output
```
No private data in logs: no headers, query strings, IPs, emails, passwords or tokens. Users are identified by `userId` only.

**Correlation id**: the gateway sets `X-Request-Id` (or keeps a valid one sent by the client) and passes it on. Each service writes it as `requestId` on every log line and sends it back in the response. To follow one request: `docker compose logs | grep <id>`.

**Metrics**: each service exposes Prometheus counters on `GET /metrics` (not routed by the gateway):
- `http_requests_total` and `http_request_duration_seconds`, by method, route pattern and status
- `auth_login_attempts_total`, `auth_registrations_total`, `auth_token_refreshes_total`, by outcome (`reused` should stay at 0)
- `realtime_connections`, `realtime_subscribed_channels` (= Redis subscriptions), `realtime_events_delivered_total`
- process metrics (CPU, memory, event loop)

```bash
curl http://localhost:3003/metrics
```

**Prometheus** (started by `docker compose up`): http://localhost:9090. It reads `/metrics` of each service every 15 s and keeps 15 days of history. Config in `docker/prometheus/`.
- *Graph* tab: query metrics, e.g. `sum by (service) (rate(http_requests_total[5m]))` (requests per second).
- *Status > Targets*: every service should be `UP`.
- *Alerts*: service down, more than 5% of 5xx, slow requests, refresh token reused, login brute force. They are only shown in the UI (no Alertmanager yet, so no notification).

A new service is added in `docker/prometheus/prometheus.yml` (`scrape_configs`). Grafana is not set up yet.

## TODO

### Backend

#### Essential
- Sign up, log in, log out (JWT) Lisa
- Basic user profile (username, avatar) Lisa
- database - Etienne
- Add and remove friend Mathis
- profil status Mathis
- Create, join (with an invite code) and leave a community Etienne
- Create, edit and delete text channels Etienne
- Send, edit and delete messages Celia
- Message history with pagination Celia
- Real-time updates with WebSocket Celia
- Split into services (auth, community, messaging, real-time)
- Docker Compose, config with env variables, database migrations
- Health check endpoints, logs, error handling - Etienne
- API docs (OpenAPI), tests, a clear README

#### Secondary
- Simple roles: owner, admin, member
- Scaling: multiple WebSocket servers (Redis or NATS), message queue, database sharding
- High availability: database replicas, load balancer
- Monitoring: tracing, metrics, alerts
- Rate limiting and anti-spam
- Private messages (DMs)
- File and image uploads
- Reactions, threads, mentions
- Online status and "is typing"
- Push notifications
- Message search
- Moderation and detailed permissions
- Login with Google
- Voice and video calls

### Frontend
#### Essential

- Login and register pages, protected routes Lisa
- Profil Lisa
- Community list, then channel list, then messages Etienne
- Send, edit and delete messages  Etienne
- Load older messages on scroll
- Create or join a community, create a channel Etienne
- Member list Lisa
- Live updates without reloading (WebSocket) Celia
- Dark and light themes
- Responsive (works on mobile and desktop)
- Accessible (keyboard, contrast, ARIA)
- 404 page and "access denied" page
- Error handling: show errors, never crash
- Loading states, automatic WebSocket reconnection
- Reusable components, easy to install

#### Secondary
- Edit profile and avatar
- Private messages
- Reactions, mentions, Markdown
- Online status and "is typing"
- Browser notifications, unread counters
- Send images and files
- Multiple languages, offline mode
