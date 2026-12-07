-- Up Migration

CREATE TABLE users (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  google_sub  text UNIQUE,
  password_hash text,
  email       text NOT NULL UNIQUE,
  username    text NOT NULL CHECK (char_length(username) BETWEEN 1 AND 32),
  avatar_url  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (google_sub IS NOT NULL OR password_hash IS NOT NULL)
);

-- Down Migration

DROP TABLE users;
