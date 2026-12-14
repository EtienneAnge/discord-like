-- Up Migration

-- Pourquoi cette migration : mesuré sur 500 000 messages, PostgreSQL lisait parfois l'historique
-- d'un channel en parcourant la clé primaire (id seul) du plus récent au plus ancien, tous channels
-- confondus, et en écartant un par un les messages des autres channels : 49 ms au lieu de 0,07 ms
-- pour la première page. Ça arrive quand un channel contient une grande part des messages mais que
-- les plus récents de la table sont ailleurs (un gros channel devenu calme, par exemple).
-- Tant qu'un index trié sur id seul existe, ce mauvais chemin reste possible : on le retire.

-- 1. La clé primaire devient (channel_id, id) : les messages d'un même channel sont rangés ensemble,
--    dans l'ordre d'envoi. L'historique s'y lit directement, quel que soit le nombre de messages
--    des autres channels. C'est aussi le modèle de Cassandra, envisagé plus tard pour messaging
--    (clé de partition channel_id, puis tri par id).
ALTER TABLE messages DROP CONSTRAINT messages_pkey;
ALTER TABLE messages ADD PRIMARY KEY (channel_id, id);

-- 2. L'identifiant reste unique dans toute la table grâce à une contrainte d'exclusion
--    (« deux lignes ne peuvent pas avoir le même id ») construite sur un index de hachage.
--    Cet index retrouve un message par son id (modifier, supprimer) mais ne sait pas trier :
--    PostgreSQL ne peut donc plus s'en servir pour parcourir l'historique.
ALTER TABLE messages ADD CONSTRAINT messages_id_key EXCLUDE USING hash (id WITH =);

-- 3. L'index partiel de l'historique fait maintenant double emploi avec la clé primaire.
--    Les messages supprimés sont écartés pendant la lecture, ce qui ne coûte presque rien
--    tant que les suppressions restent rares.
DROP INDEX messages_channel_id_id_idx;

-- Note pour une grosse table en production : ces ALTER TABLE bloquent les écritures le temps
-- de construire les index. On construirait alors d'abord l'index avec CREATE UNIQUE INDEX
-- CONCURRENTLY, puis ADD PRIMARY KEY USING INDEX. Ici, la table est encore petite.

-- Down Migration

CREATE INDEX messages_channel_id_id_idx
  ON messages (channel_id, id DESC)
  WHERE deleted_at IS NULL;
ALTER TABLE messages DROP CONSTRAINT messages_id_key;
ALTER TABLE messages DROP CONSTRAINT messages_pkey;
ALTER TABLE messages ADD PRIMARY KEY (id);
