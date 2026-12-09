import type { Pool } from "pg";

export interface NewRefreshToken {
  userId: string;
  familyId: string;
  hash: string;
  expiresAt: Date;
}

export type ConsumeResult = { userId: string; familyId: string } | "reused" | null;

export interface RefreshTokenStore {
  create(token: NewRefreshToken): Promise<void>;
  consume(hash: string): Promise<ConsumeResult>;
  revokeFamily(hash: string): Promise<void>;
}

export function postgresRefreshTokens(pool: Pool): RefreshTokenStore {
  return {
    async create({ userId, familyId, hash, expiresAt }) {
      await pool.query(
        `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)`,
        [userId, familyId, hash, expiresAt],
      );
    },
    async consume(hash) {
      const consumed = await pool.query<{ userId: string; familyId: string }>(
        `UPDATE refresh_tokens SET used_at = now()
         WHERE token_hash = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()
         RETURNING user_id AS "userId", family_id AS "familyId"`,
        [hash],
      );
      if (consumed.rows[0]) return consumed.rows[0];

      const revoked = await pool.query(
        `UPDATE refresh_tokens SET revoked_at = now()
         WHERE revoked_at IS NULL
           AND family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1 AND used_at IS NOT NULL)`,
        [hash],
      );
      return revoked.rowCount ? "reused" : null;
    },
    async revokeFamily(hash) {
      await pool.query(
        `UPDATE refresh_tokens SET revoked_at = now()
         WHERE revoked_at IS NULL
           AND family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1)`,
        [hash],
      );
    },
  };
}
