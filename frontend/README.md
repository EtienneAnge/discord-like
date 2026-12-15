# Frontend

Web client of the community messaging app: Vue 3, TypeScript, Vite, Pinia and Vue Router.

## Start

Needs Node.js 22.18+ or 24.12+, and the backend running (see the [main README](../README.md#start)).

```bash
npm install
npm run dev
```

Then open http://localhost:5173. If the whole stack runs in Docker, free that port first with `docker compose stop front`.

## Configuration

Every call goes through the API gateway. These variables are optional, for example in a `.env.local` file:

| Variable | Default | Use |
|---|---|---|
| `VITE_API_URL` | `http://localhost:8080` | Address of the API gateway |
| `VITE_AUTH_URL`, `VITE_COMMUNITY_URL`, `VITE_MESSAGING_URL`, `VITE_SOCIAL_URL` | `VITE_API_URL` | Call one service directly |
| `VITE_REALTIME_URL` | `VITE_API_URL` with `ws` and `/ws` | Connect to the real-time service directly, e.g. `ws://localhost:3005/ws` |

## Commands

| Command | Use |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Type check, then production build in `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run test:unit` | Unit tests (Vitest) |
| `npm run lint` | Oxlint and ESLint, with automatic fixes |
| `npm run format` | Prettier |

## Organization

| Folder in `src/` | Content |
|---|---|
| `views/` | One component per page: login, chat, friends, profile, 404 |
| `components/` | Reusable interface components |
| `composables/` | API calls and state of each feature (communities, messages, members, friends, status, theme) |
| `stores/session.ts` | Signed-in user, tokens and their automatic refresh |
| `router/` | Routes, and redirection to the login page |
| `assets/base.css` | Colors of the light and dark themes |

- **API calls** go through `apiRequest()` (`composables/api.ts`), which adds the token and turns API errors into exceptions. `errorMessage()` gives the text to show. The session store and the profile page call `fetch` or `authFetch` directly.
- **New messages** arrive live through one WebSocket shared by the whole app (`composables/useRealtime.ts`, address `ws://<gateway>/ws`, or `VITE_REALTIME_URL`). The token is sent in the first message and renewed before it expires. After each (re)connection, the open channel reloads its latest page to catch up on what was missed. If the connection drops, it retries after 1, 2, 4… up to 30 seconds and shows "Reconnexion…". See [ADR 010](../docs/adr/010-websocket-realtime.md).
