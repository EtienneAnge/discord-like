-- Up Migration

-- user ids come from the auth service: no foreign key, it lives in another database
CREATE TABLE communities (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  owner_id    uuid NOT NULL,
  invite_code text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE community_members (
  community_id uuid NOT NULL REFERENCES communities (id) ON DELETE CASCADE,
  user_id      uuid NOT NULL,
  joined_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (community_id, user_id)
);
CREATE INDEX community_members_user_id_idx ON community_members (user_id);

CREATE TABLE channels (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  community_id uuid NOT NULL REFERENCES communities (id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX channels_community_id_idx ON channels (community_id);

-- Down Migration

DROP TABLE channels;
DROP TABLE community_members;
DROP TABLE communities;
