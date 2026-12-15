# Service messaging

Messages des salons textuels : envoi, modification, suppression et historique paginé.

| | |
|---|---|
| **Port** | 3002 |
| **Base** | `messaging` (`messages`) |
| **Dépend de** | PostgreSQL, auth (JWKS), community (appartenance au salon), Redis (optionnel) |
| **Routes de la gateway** | `/channels/:id/messages` |
| **Contrat d'API** | [`backend/openapi.messaging.yaml`](../../backend/openapi.messaging.yaml) |
| **Décisions** | [ADR 004](../adr/004-postgresql-then-wide-column-for-messages.md) (base), [ADR 006](../adr/006-uuidv7-cursor-pagination.md) (identifiants et pagination), [ADR 010](../adr/010-websocket-realtime.md) (événements) |

## Lancer sans Docker

Nécessite PostgreSQL et les services auth et community.

```bash
cd backend
npm install
cp .env.messaging.example .env.messaging
npm run db:migrate:messaging
npm run dev:messaging
```

## Routes

Toutes demandent `Authorization: Bearer <token>`.

| Méthode | Route | Rôle |
|---|---|---|
| `GET` | `/channels/:channelId/messages?limit=50&before=<id>` | Messages, du plus récent au plus ancien. `limit` de 1 à 100 (50 par défaut). Page précédente : `before` = identifiant du plus ancien message reçu |
| `POST` | `/channels/:channelId/messages` | Envoyer `{"content": "..."}` (1 à 4 000 caractères) |
| `PATCH` | `/channels/:channelId/messages/:messageId` | Modifier `{"content": "..."}` (auteur) |
| `DELETE` | `/channels/:channelId/messages/:messageId` | Supprimer (auteur) |

## Règles

- Non-membre du salon ou salon inconnu : `404 Channel not found`, pour ne pas révéler qu'un salon existe.
- Pas l'auteur : `403`.
- Community injoignable : `503`.

## Événements

Après chaque changement, messaging publie `message.created`, `message.updated` ou `message.deleted` dans Redis pour le [service realtime](realtime.md). Sans `REDIS_URL`, les événements sont seulement journalisés, sans le contenu du message. Une panne de Redis ne fait jamais échouer une requête.
