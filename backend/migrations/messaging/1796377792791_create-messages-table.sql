-- Up Migration

-- Pas de clé étrangère vers users ni channels : ces tables appartiennent aux services
-- auth et community, qui ont chacun leur propre base (une base par service).
CREATE TABLE messages (
  -- UUIDv7 : unique sans coordination entre serveurs, et trié dans l'ordre chronologique,
  -- ce qui sert directement de curseur pour la pagination de l'historique.
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  channel_id  uuid NOT NULL,
  author_id   uuid NOT NULL,
  content     text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  edited_at   timestamptz,
  -- Suppression douce : le message reste en base mais l'API ne le renvoie plus.
  deleted_at  timestamptz
);

-- Sert à l'historique d'un channel : « les N messages non supprimés avant tel id ».
-- L'index est partiel (WHERE deleted_at IS NULL) : il ne contient que les messages visibles.
CREATE INDEX messages_channel_id_id_idx
  ON messages (channel_id, id DESC)
  WHERE deleted_at IS NULL;

-- Down Migration

DROP TABLE messages;
