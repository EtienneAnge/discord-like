# ADR 004 : PostgreSQL pour tous les services, migration prévue des messages vers ScyllaDB / Cassandra

* **Statut :** Accepté (migration des messages : conçue, non développée)
* **Date :** 2026-12-14

## 1. Contexte
Chaque service a sa base ([ADR 002](002-microservices-database-per-service.md)). Il faut choisir une technologie pour chacune. Les données sont de deux natures :

* **relationnelles et peu volumineuses** : utilisateurs, communautés, membres, salons, amitiés. Elles ont besoin de contraintes (unicité d'un e-mail, d'un code d'invitation, d'une amitié) et de transactions.
* **les messages** : de loin le plus gros volume, en ajout continu, presque toujours lus de la même façon (« les N derniers messages de ce salon, avant tel message »), rarement modifiés.

## 2. Décision

### 2.1 Aujourd'hui : PostgreSQL 18 partout
* Une instance PostgreSQL en développement, avec **une base logique et un rôle par service** (`docker/postgres/init/`).
* Schéma versionné par des migrations SQL `node-pg-migrate` ([ADR 008](008-migration-containers.md)).
* Les contraintes métier sont aussi dans la base (`CHECK`, `UNIQUE`, index uniques partiels) : elles tiennent même sous accès concurrent.
* Requêtes toujours paramétrées (`$1, $2…`), jamais de concaténation : pas d'injection SQL.
* Version 18 choisie pour sa fonction native `uuidv7()` ([ADR 006](006-uuidv7-cursor-pagination.md)).

Table des messages (`backend/migrations/messaging/`) : `id uuid` (UUIDv7), `channel_id`, `author_id`, `content` (1 à 4 000 caractères), `created_at`, `edited_at`, `deleted_at` (suppression douce). La **clé primaire est `(channel_id, id)`** : les messages d'un salon sont rangés ensemble, dans l'ordre d'envoi, et l'historique s'y lit directement. L'unicité de `id` seul est garantie par une contrainte d'exclusion sur un index de hachage, qui retrouve un message par son id (modifier, supprimer) sans pouvoir servir à parcourir l'historique. Ce choix vient d'une mesure sur 500 000 messages : avec un index trié sur `id` seul, PostgreSQL parcourait parfois toute la table au lieu du salon (49 ms au lieu de 0,07 ms pour la première page). Voir la migration `1797260893074_key-messages-by-channel.sql`.

### 2.2 À l'échelle : messages dans ScyllaDB (ou Cassandra)
Quand une seule instance PostgreSQL ne suffit plus pour les messages, seule la base de messaging change :

```
CREATE TABLE messages (
  channel_id uuid,
  bucket     int,        -- mois de création (ex. 202612) : borne la taille d'une partition
  id         timeuuid,   -- ordre chronologique, comme l'UUIDv7 actuel
  author_id  uuid,
  content    text,
  edited_at  timestamp,
  deleted    boolean,
  PRIMARY KEY ((channel_id, bucket), id)
) WITH CLUSTERING ORDER BY (id DESC);
```

* La **clé de partition** `(channel_id, bucket)` répartit les salons sur tous les nœuds ; un salon très actif n'enfle pas une partition sans limite grâce au découpage par mois.
* L'historique devient une lecture séquentielle d'une seule partition, déjà triée : la même requête que l'index PostgreSQL actuel.
* Le code est prêt pour ce changement : le service messaging dépend de l'interface `MessageRepository`, pas de PostgreSQL. Il suffit d'écrire une deuxième implémentation.
* Le schéma PostgreSQL suit déjà ce modèle : clé `(channel_id, id)` aujourd'hui, partition `(channel_id, bucket)` triée par `id` demain.
* Migration sans interruption : écriture dans les deux bases, recopie de l'historique, bascule des lectures, puis arrêt de l'écriture dans PostgreSQL.

### 2.3 Disponibilité des bases PostgreSQL restantes
* Un primaire et des **réplicas en réplication continue**, avec bascule automatique (Patroni ou service managé).
* Les lectures fréquentes (liste des communautés, des membres, des amis) peuvent aller sur les réplicas.
* Sauvegardes continues (WAL archivé) permettant une restauration à un instant précis.

## 3. Alternatives écartées
* **MongoDB pour tout** : pas de contraintes d'unicité entre documents aussi simples ni de transactions aussi naturelles pour les données relationnelles, et pas d'avantage décisif pour les messages face à une base orientée colonnes.
* **ScyllaDB dès maintenant** : plus complexe à faire tourner et à tester, sans bénéfice au volume d'un MVP. PostgreSQL, avec sa clé primaire `(channel_id, id)`, suffit largement à ce stade.
* **Une base par service dans des instances séparées dès maintenant** : isolation plus forte mais coût de ressources inutile en développement. La séparation par base et par rôle garde l'isolation logique.

## 4. Conséquences
**Positives**
* Une seule technologie à maîtriser et à exploiter pour le MVP.
* Le chemin vers l'échelle est tracé et limité au seul service messaging.

**Négatives**
* En développement, les quatre bases partagent la même instance : une surcharge de l'une ralentit les autres. En production, chaque service aurait son instance (ou son cluster).
* ScyllaDB n'offre ni jointure ni transaction multi-partitions : tout ce qui dépasse « l'historique d'un salon » (recherche plein texte, statistiques) devra passer par un autre outil (ex. un index de recherche alimenté par les événements `message.*`).
