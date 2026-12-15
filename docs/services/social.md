# Service social

Demandes d'amis, amitiés et statut de profil.

| | |
|---|---|
| **Port** | 3004 |
| **Base** | `social` (`friend_requests`, `friendships`, `user_statuses`) |
| **Dépend de** | PostgreSQL, auth (JWKS) |
| **Routes de la gateway** | `/friends`, `/status` |
| **Contrat d'API** | [`backend/openapi.social.yaml`](../../backend/openapi.social.yaml) |
| **Décision** | [ADR 001](../adr/001-social-module.md) |

## Lancer sans Docker

Nécessite PostgreSQL 18 avec la base `social` (`docker/postgres/init/04-social.sql`) et le service auth.

```bash
cd backend
npm install
cp .env.social.example .env.social
npm run db:migrate:social
npm run dev:social
```

## Routes

Toutes demandent `Authorization: Bearer <token>`.

| Méthode | Route | Rôle |
|---|---|---|
| `GET` | `/friends` | Lister mes amis |
| `DELETE` | `/friends/:friendId` | Retirer un ami |
| `GET` / `POST` | `/friends/requests` | Lister / envoyer des demandes |
| `POST` | `/friends/requests/:requestId/accept` | Accepter une demande |
| `POST` | `/friends/requests/:requestId/decline` | Refuser une demande |
| `DELETE` | `/friends/requests/:requestId` | Annuler une demande envoyée |
| `GET` / `PUT` / `PATCH` | `/status/me` | Lire / modifier mon statut |
| `GET` | `/status/:userId` | Statut d'un utilisateur |
| `GET` | `/status?userIds=id1,id2` | Statuts de plusieurs utilisateurs |
