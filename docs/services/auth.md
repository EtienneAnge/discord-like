# Service auth

Inscription, connexion (e-mail ou Google), émission des JWT, sessions et profils.

| | |
|---|---|
| **Port** | 3003 |
| **Base** | `auth` (`users`, `refresh_tokens`) |
| **Dépend de** | PostgreSQL |
| **Routes de la gateway** | `/auth`, `/users` |
| **Contrat d'API** | [`backend/openapi.auth.yaml`](../../backend/openapi.auth.yaml) |
| **Décision** | [ADR 003](../adr/003-jwt-rs256-jwks.md) |

## Lancer sans Docker

Nécessite PostgreSQL 18 avec la base `auth` (`docker/postgres/init/02-auth.sql`), par exemple avec `docker compose up -d postgres`.

```bash
cd backend
npm install
cp .env.auth.example .env.auth
npm run keys:auth          # une seule fois : crée la clé de signature des JWT
npm run db:migrate:auth    # à relancer quand une migration est ajoutée
npm run dev:auth
```

## Connexion Google

Optionnelle : l'inscription et la connexion par e-mail fonctionnent sans configuration.

| | Où définir `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` | URI de redirection à déclarer chez Google |
|---|---|---|
| **Avec Docker** | `.env` à la racine du dépôt | `http://localhost:8080/auth/google/callback` |
| **Sans Docker** | `backend/.env.auth` | `http://localhost:3003/auth/google/callback` |

Utiliser ensuite le bouton Google de la page de connexion du front (`FRONT_URL`, par défaut `http://localhost:5173`).

## Sessions

- La connexion renvoie un JWT de courte durée (`token`, 5 minutes) et un `refresh_token` opaque (30 jours, stocké haché, utilisable une seule fois).
- **Renouveler** : `POST /auth/token` avec `{"grant_type":"refresh_token","refresh_token":"..."}` renvoie une nouvelle paire. Un refresh token utilisé deux fois révoque toute la session.
- **Se déconnecter** : `POST /auth/revoke` avec `{"refresh_token":"..."}`. Le JWT reste valide jusqu'à son expiration.
- Durées réglables avec `TOKEN_TTL_SECONDS` et `REFRESH_TOKEN_TTL_SECONDS`.

## Limitation des tentatives

`POST /auth/login` accepte 5 tentatives par e-mail et par minute. Au-delà : `429` avec un en-tête `Retry-After`, même avec le bon mot de passe. Les compteurs sont dans la mémoire de chaque instance. Réglable avec `LOGIN_RATE_LIMIT` et `LOGIN_RATE_WINDOW_SECONDS`.

## Profils

Routes protégées par `Authorization: Bearer <token>` :

| Méthode | Route | Rôle |
|---|---|---|
| `GET` | `/users/me` | Mon profil, avec mon e-mail |
| `PATCH` | `/users/me` | Modifie seulement les champs envoyés (JSON Merge Patch, `Content-Type: application/merge-patch+json`) |
| `GET` | `/users/:id` | Profil public d'un autre utilisateur (id, username, avatarUrl), sans l'e-mail |

- `username` : 3 à 32 caractères.
- `avatarUrl` : une URL `https`, ou `null` pour la supprimer. L'envoi de fichiers image n'est pas développé.

## Protéger une route dans un autre service

```ts
import { verifyJwt } from "./middlewares/verifyJwt.js";
router.get("/example", verifyJwt, (req, res) => res.json({ userId: res.locals.userId }));
```

Le middleware vérifie le JWT localement avec les clés publiques d'auth (`/auth/.well-known/jwks.json`). Réglable avec `AUTH_JWKS_URL`, `JWT_ISSUER` et `JWT_AUDIENCE`.
