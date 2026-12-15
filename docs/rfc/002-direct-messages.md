# RFC 002 : Messages privés

* **Statut :** Proposée, non développée
* **User story :** US-35
* **Services concernés :** messaging (données et API), social (amitié), realtime (direct)

## Besoin
Discuter à deux avec un ami, hors de toute communauté, avec les mêmes fonctions que dans un salon.

## Données (base `messaging`)
```sql
CREATE TABLE conversations (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  user_a_id  uuid NOT NULL,
  user_b_id  uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_a_id < user_b_id),
  UNIQUE (user_a_id, user_b_id)
);
CREATE INDEX ON conversations (user_b_id);
```
Les deux identifiants sont rangés dans l'ordre : une paire d'amis n'a qu'une conversation, même si les deux la créent en même temps. Les messages vont dans la table `messages` existante, avec l'identifiant de la conversation dans `channel_id` : historique, pagination et modification sont réutilisés.

## API
| Route | Effet |
|---|---|
| `POST /conversations` `{"userId": "..."}` | Ouvre la conversation. `201`, ou `200` si elle existe déjà. `403` si ce n'est pas un ami |
| `GET /conversations` | Mes conversations |
| `/conversations/:id/messages` | Mêmes routes et mêmes règles que `/channels/:id/messages` |

* **Accès** : messaging vérifie lui-même que l'utilisateur est l'un des deux participants (`404` sinon), sans appeler community.
* **Amitié** : vérifiée seulement à la création, avec `GET /friends` de social et le token de l'utilisateur (timeout de 2 s).
* **Gateway** : ajouter `location /conversations` vers messaging.

## Événements
Les mêmes `message.created`, `message.updated` et `message.deleted`, publiés sur les canaux Redis `user:<id>` des deux participants. Realtime abonne chaque connexion à son propre canal `user:<id>` après l'authentification. Le destinataire reçoit ainsi un message même si la conversation n'est pas ouverte, et il n'y a pas de droit à vérifier : l'identifiant vient du token.

## Pannes et cas limites
* **social en panne** : `503` à la création. Les conversations existantes fonctionnent.
* **Redis en panne** : comme pour les salons, le message est enregistré et apparaît au prochain chargement.
* **Amitié retirée** : la conversation reste ouverte aux deux. Bloquer quelqu'un est un besoin séparé, à traiter avant une ouverture au public.

## Alternative écartée
**Une communauté cachée à deux membres** : aucun nouveau code dans messaging, mais community devrait filtrer ces fausses communautés partout.

## Terminé quand
Deux amis échangent en direct, et un troisième utilisateur reçoit `404` sur toutes les routes de la conversation.
