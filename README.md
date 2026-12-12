# Discord like web app (Micro-service and frontend project)

## Frontend
### Start
To start dev runtime : 
```bash
cd frontend
npm install
npm run dev
```


## Backend
```bash
cd backend
npm install
cp .env.example .env
npm run dev
```

### API docs (OpenAPI)
- Swagger UI: http://localhost:3001/docs
- JSON spec: http://localhost:3001/openapi.json
- Generate `backend/openapi.json`: `npm run openapi`

Routes are documented from the zod schemas with `registry.registerPath()` (see `src/openapi.ts` and `src/communities.ts`).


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
Email sign up and sign in work out of the box. Google sign-in is optional: set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env.auth` (redirect URI `http://localhost:3003/auth/google/callback`), then open http://localhost:3003/auth/google/login.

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
- Real-time updates with WebSocket
- Split into services (auth, community, messaging, real-time)
- Docker Compose, config with env variables, database migrations
- Health check endpoints, logs, error handling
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
- Live updates without reloading (WebSocket)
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
