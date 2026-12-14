# ADR 006 : Identifiants UUIDv7 et pagination par curseur

* **Statut :** Accepté
* **Date :** 2026-12-14

## 1. Contexte
Les identifiants sont créés par plusieurs services, et à terme par plusieurs instances d'un même service, chacune avec sa base. L'historique d'un salon peut compter des millions de messages et doit se charger par pages, du plus récent au plus ancien, pendant que de nouveaux messages arrivent.

## 2. Décision

### 2.1 UUIDv7 pour toutes les clés primaires
* Générés par PostgreSQL 18 : `id uuid PRIMARY KEY DEFAULT uuidv7()`.
* Un UUIDv7 commence par l'horodatage en millisecondes : **trier les identifiants revient à trier par date de création**, y compris comparés comme chaînes de caractères (le front s'en sert pour ordonner les messages).
* Uniques sans coordination : aucune séquence centrale, compatible avec plusieurs instances ou une future base distribuée ([ADR 004](004-postgresql-then-wide-column-for-messages.md)).
* Non devinables d'un élément à l'autre, contrairement à un entier auto-incrémenté (`/channels/42` → `/channels/43`).

### 2.2 Pagination par curseur pour l'historique des messages
```
GET /channels/:channelId/messages?limit=50&before=<id du plus ancien message affiché>
```
* Réponse : au plus `limit` messages (défaut 50, maximum 100) dont l'id est inférieur à `before`, du plus récent au plus ancien.
* Requête : `WHERE channel_id = $1 AND id < $2 AND deleted_at IS NULL ORDER BY id DESC LIMIT $3`, servie directement par la clé primaire `(channel_id, id)` ([ADR 004](004-postgresql-then-wide-column-for-messages.md)).
* `limit` ou `before` invalides : `400`. Implémenté dans `backend/src/messaging/messages/` et décrit dans [`openapi.messaging.yaml`](../../backend/openapi.messaging.yaml).
* Une page incomplète signifie qu'il n'y a plus de messages plus anciens.

## 3. Alternatives écartées
* **Entiers auto-incrémentés** : nécessitent une séquence par base, ne se fusionnent pas entre bases, et sont énumérables.
* **UUIDv4** : uniques mais aléatoires, donc dispersés dans l'index B-tree (insertions coûteuses) et sans ordre chronologique.
* **Pagination par `OFFSET`** : coûte de plus en plus cher en avançant (la base parcourt toutes les lignes sautées), et décale les pages quand un message arrive ou est supprimé pendant la lecture (doublons ou trous).
* **Curseur sur `created_at`** : deux messages peuvent avoir le même horodatage ; il faudrait un curseur composite. L'UUIDv7 est unique et ordonné à la fois.

## 4. Conséquences
**Positives**
* Coût constant quelle que soit la profondeur dans l'historique.
* Pas de doublon ni de trou quand de nouveaux messages arrivent pendant la lecture.
* Même modèle de requête qu'une partition triée dans ScyllaDB : la migration future ne change pas l'API.

**Négatives**
* Impossible de sauter directement à « la page 37 » : inutile pour une messagerie, qui défile.
* La date de création est lisible dans l'identifiant : acceptable, elle est de toute façon renvoyée avec chaque message.
* Les identifiants font 36 caractères dans les URL.
