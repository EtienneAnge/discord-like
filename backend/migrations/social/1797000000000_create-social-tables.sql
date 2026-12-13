-- Up Migration

CREATE TABLE friendships (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  user_a_id  text NOT NULL,
  user_b_id  text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_a_id < user_b_id),
  CONSTRAINT friendships_pair_unique UNIQUE (user_a_id, user_b_id)
);

CREATE INDEX idx_friendships_user_b_id
  ON friendships (user_b_id);

CREATE TABLE friend_requests (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  requester_id text NOT NULL,
  addressee_id text NOT NULL,
  status       text NOT NULL CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (requester_id <> addressee_id)
);

CREATE UNIQUE INDEX friend_requests_unique_pending_pair_idx
  ON friend_requests (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id))
  WHERE status = 'PENDING';

CREATE INDEX idx_friend_requests_addressee
  ON friend_requests (addressee_id, status, created_at DESC);

CREATE INDEX idx_friend_requests_requester
  ON friend_requests (requester_id, status, created_at DESC);

CREATE TABLE user_statuses (
  user_id       text PRIMARY KEY,
  status        text NOT NULL CHECK (status IN ('ONLINE', 'IDLE', 'DND', 'OFFLINE')),
  custom_status text CHECK (custom_status IS NULL OR char_length(custom_status) <= 128),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Down Migration

DROP TABLE user_statuses;
DROP TABLE friend_requests;
DROP TABLE friendships;
