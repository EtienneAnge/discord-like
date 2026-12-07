import { DatabaseError, type Pool } from "pg";

export interface GoogleProfile {
  sub: string;
  email: string;
  username: string;
  avatarUrl: string | null;
}

export interface PublicUser {
  id: string;
  username: string;
  email: string;
}

export interface NewUser {
  username: string;
  email: string;
  passwordHash: string;
}

export class EmailAlreadyUsedError extends Error {}

function rethrow(error: unknown): never {
  if (error instanceof DatabaseError && error.constraint === "users_email_key") {
    throw new EmailAlreadyUsedError();
  }
  throw error;
}

export interface UserRepository {
  create(user: NewUser): Promise<PublicUser>;
  findCredentials(email: string): Promise<{ id: string; passwordHash: string | null } | null>;
  findOrCreate(profile: GoogleProfile): Promise<{ id: string }>;
}

export function postgresUsers(pool: Pool): UserRepository {
  return {
    async findCredentials(email) {
      const result = await pool.query<{ id: string; passwordHash: string | null }>(
        `SELECT id, password_hash AS "passwordHash" FROM users WHERE email = $1`,
        [email],
      );
      return result.rows[0] ?? null;
    },
    async create({ username, email, passwordHash }) {
      const result = await pool
        .query<PublicUser>(
          `INSERT INTO users (username, email, password_hash)
           VALUES ($1, $2, $3)
           RETURNING id, username, email`,
          [username, email, passwordHash],
        )
        .catch(rethrow);
      return result.rows[0]!;
    },
    async findOrCreate({ sub, email, username, avatarUrl }) {
      const result = await pool
        .query<{ id: string }>(
        `INSERT INTO users (google_sub, email, username, avatar_url)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (google_sub) DO UPDATE SET email = EXCLUDED.email
         RETURNING id`,
        [sub, email, username, avatarUrl],
        )
        .catch(rethrow);
      return result.rows[0]!;
    },
  };
}
