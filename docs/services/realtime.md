# Service realtime

Transmet aux navigateurs, par WebSocket, les messages envoyés, modifiés et supprimés. La présence et « est en train d'écrire » sont conçus, pas développés.

| | |
|---|---|
| **Port** | 3005 |
| **Base** | aucune |
| **Dépend de** | Redis, auth (JWKS), community (appartenance au salon) |
| **Route de la gateway** | `/ws` |
| **Contrat** | `backend/src/realtime/protocol.ts` |
| **Décision** | [ADR 010](../adr/010-websocket-realtime.md) (protocole complet, codes de fermeture, conception) |

## Lancer sans Docker

Messaging doit publier dans le même Redis : décommenter `REDIS_URL` dans `.env.messaging`.

```bash
docker compose up -d redis   # à la racine du dépôt
cd backend
npm install
cp .env.realtime.example .env.realtime
npm run dev:realtime
```

## Protocole

Messages JSON sur `ws://localhost:8080/ws` (par la gateway) ou `ws://localhost:3005/ws` (accès direct).

1. Envoyer `{"type":"auth","token":"<JWT>"}` dans les 5 secondes. Le token ne passe jamais dans l'URL. Réponse : `{"type":"ready","expiresAt":"..."}`.
2. Envoyer `{"type":"subscribe","channelId":"<id>"}`. Réponse : `{"type":"subscribed","channelId":"<id>"}` pour un membre, sinon `{"type":"error","code":"channel_not_found","channelId":"<id>"}`.
3. Recevoir `message.created`, `message.updated` et `message.deleted`, avec le même format de message que l'API REST.
4. Envoyer un nouveau message `auth` avant l'expiration du token, sinon la connexion est fermée avec le code `4001`.

Après chaque (re)connexion, recharger la dernière page par l'API REST pour récupérer les messages envoyés pendant la coupure.
