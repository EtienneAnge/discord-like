# Service community

Communautés, membres, codes d'invitation et salons textuels. Les salons sont ici car leurs droits dépendent de l'appartenance à la communauté.

| | |
|---|---|
| **Port** | 3001 |
| **Base** | `community` (`communities`, `community_members`, `channels`) |
| **Dépend de** | PostgreSQL, auth (JWKS) |
| **Routes de la gateway** | `/communities`, `/channels` (sauf `/channels/:id/messages`) |
| **Contrat d'API** | Swagger UI sur http://localhost:3001/docs, spécification sur `/openapi.json` |

La spécification est générée à partir des schémas zod qui valident aussi les requêtes. `npm run openapi:community` l'écrit dans `openapi.community.json`.

## Lancer sans Docker

Nécessite PostgreSQL et le service auth.

```bash
cd backend
npm install
cp .env.community.example .env.community
npm run db:migrate:community
npm run dev:community
```

## Routes

Toutes demandent `Authorization: Bearer <token>`.

| Méthode | Route | Rôle |
|---|---|---|
| `POST` | `/communities` | Créer une communauté (on en devient propriétaire et membre) |
| `GET` | `/communities` | Lister mes communautés |
| `POST` | `/communities/join` | Rejoindre avec `{"inviteCode": "..."}` |
| `GET` | `/communities/:id` | Lire une communauté |
| `PATCH` | `/communities/:id` | Renommer (propriétaire) |
| `DELETE` | `/communities/:id` | Supprimer avec ses salons (propriétaire) |
| `GET` | `/communities/:id/members` | Lister les identifiants des membres |
| `POST` | `/communities/:id/leave` | Quitter (sauf le propriétaire) |
| `GET` / `POST` | `/communities/:id/channels` | Lister / créer des salons (création : propriétaire) |
| `GET` / `PATCH` / `DELETE` | `/channels/:id` | Lire / renommer / supprimer un salon (modification : propriétaire) |

## Règles

- Non-membre : `404`, pour ne pas révéler qu'une communauté existe.
- Membre mais pas propriétaire : `403`.
- Noms : 1 à 100 caractères.
- Erreurs au même format qu'auth (`application/problem+json`).
