# RFC 004 : Recherche dans les messages

* **Statut :** Proposée, non développée
* **User story :** US-37
* **Service concerné :** messaging, puis un service `search` à grande échelle

## Besoin
Retrouver les messages d'un salon contenant certains mots, du plus récent au plus ancien.

## Étape 1 : PostgreSQL
Suffisante tant que les messages sont dans PostgreSQL, sans nouveau composant à exploiter.

```sql
CREATE INDEX messages_search_idx ON messages
  USING gin (to_tsvector('french', content))
  WHERE deleted_at IS NULL;
```
Sur une table déjà volumineuse, utiliser `CREATE INDEX CONCURRENTLY`, hors transaction, pour ne pas bloquer les écritures.

```sql
SELECT … FROM messages
WHERE channel_id = $1 AND deleted_at IS NULL
  AND to_tsvector('french', content) @@ websearch_to_tsquery('french', $2)
  AND ($3::uuid IS NULL OR id < $3)
ORDER BY id DESC LIMIT $4;
```

### API
`GET /channels/:id/messages/search?q=<texte>&before=<id>&limit=50`
* Même format de réponse, même pagination et même contrôle d'appartenance que l'historique.
* `q` de 2 à 200 caractères, `400` sinon. La gateway route déjà ce chemin vers messaging.
* `q` ne doit pas apparaître dans les logs : c'est déjà le cas, ils ne contiennent pas les paramètres d'URL.

### Limites
Pas de tolérance aux fautes de frappe, une seule langue, et un index de plus à mettre à jour à chaque message.

## Étape 2 : service `search`
**Déclencheur** : 95e percentile de la recherche au-dessus de 500 ms, ou passage des messages à ScyllaDB ([ADR 004](../adr/004-postgresql-then-wide-column-for-messages.md)), qui ne convient pas à cette recherche.

* Nouveau service `search` avec OpenSearch : un document par message (`id`, `channelId`, `content`), identifié par l'`id` du message.
* La route publique ne change pas, seule la gateway la dirige vers `search`, qui vérifie l'appartenance auprès de community.

### Événements
`search` consomme `message.created`, `message.updated` et `message.deleted`. Redis pub/sub ne suffit pas : un événement émis pendant une panne serait perdu, et le message resterait introuvable. Il faut :
1. une table **outbox** dans messaging, écrite dans la même transaction que le message ;
2. un relais qui la publie dans un flux conservé (Redis Streams) ;
3. un consommateur **idempotent** : un événement reçu deux fois réécrit le même document. Les événements d'un salon sont traités dans l'ordre.

Avec ScyllaDB, l'outbox est remplacée par son flux de changements (CDC).

### Pannes
* **OpenSearch en panne** : `503` sur la recherche seulement ; l'index rattrape son retard ensuite.
* **Index perdu ou faux** : il se reconstruit à partir de la base des messages, qui reste la référence.
* **Retard** : un message peut mettre quelques secondes à devenir trouvable.

## Alternative écartée
**OpenSearch tout de suite** : un composant de plus à sauvegarder, surveiller et synchroniser, avant d'avoir mesuré que PostgreSQL ne suffit pas.

## Terminé quand
Un membre retrouve un message par un mot, un message supprimé n'apparaît plus, et un non-membre reçoit `404`.
