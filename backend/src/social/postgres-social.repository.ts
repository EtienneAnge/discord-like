import type { Pool, QueryResult, QueryResultRow } from "pg";
import { SocialError } from "./social.errors.js";
import type { ISocialRepository } from "./social.repository.js";
import type {
  FriendRequest,
  FriendRequestStatus,
  Friendship,
  ListFriendRequestsFilter,
  UserPresenceStatus,
  UserStatus,
} from "./social.types.js";

export interface QueryExecutor {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<Pick<QueryResult<R>, "rows" | "rowCount">>;
}

interface FriendshipRow {
  id: string;
  user_a_id: string;
  user_b_id: string;
  created_at: Date | string;
}

interface FriendRequestRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendRequestStatus;
  created_at: Date | string;
  updated_at: Date | string;
}

interface UserStatusRow {
  user_id: string;
  status: UserPresenceStatus;
  custom_status: string | null;
  updated_at: Date | string;
}

const PG_INVALID_TEXT_REPRESENTATION = "22P02";
const PG_UNIQUE_VIOLATION = "23505";
const PENDING_PAIR_INDEX = "friend_requests_unique_pending_pair_idx";

function canonicalPair(userAId: string, userBId: string): [string, string] {
  return userAId < userBId ? [userAId, userBId] : [userBId, userAId];
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function isPgError(error: unknown, code: string): error is { code: string; constraint?: string } {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

function mapFriendship(row: FriendshipRow): Friendship {
  return {
    id: row.id,
    userAId: row.user_a_id,
    userBId: row.user_b_id,
    createdAt: toIsoString(row.created_at),
  };
}

function mapFriendRequest(row: FriendRequestRow): FriendRequest {
  return {
    id: row.id,
    requesterId: row.requester_id,
    addresseeId: row.addressee_id,
    status: row.status,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapUserStatus(row: UserStatusRow): UserStatus {
  return {
    userId: row.user_id,
    status: row.status,
    customStatus: row.custom_status,
    updatedAt: toIsoString(row.updated_at),
  };
}

export class PostgresSocialRepository implements ISocialRepository {
  private readonly pool: QueryExecutor;

  constructor(pool: Pool | QueryExecutor) {
    this.pool = pool;
  }

  async areFriends(userAId: string, userBId: string): Promise<boolean> {
    const [first, second] = canonicalPair(userAId, userBId);
    const result = await this.pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM friendships WHERE user_a_id = $1 AND user_b_id = $2
       ) AS exists`,
      [first, second],
    );
    return result.rows[0]?.exists ?? false;
  }

  async listFriendships(userId: string): Promise<Friendship[]> {
    const result = await this.pool.query<FriendshipRow>(
      `SELECT id, user_a_id, user_b_id, created_at
       FROM friendships
       WHERE user_a_id = $1 OR user_b_id = $1
       ORDER BY created_at ASC`,
      [userId],
    );
    return result.rows.map(mapFriendship);
  }

  async createFriendship(userAId: string, userBId: string): Promise<Friendship> {
    const [first, second] = canonicalPair(userAId, userBId);
    const inserted = await this.pool.query<FriendshipRow>(
      `INSERT INTO friendships (user_a_id, user_b_id)
       VALUES ($1, $2)
       ON CONFLICT (user_a_id, user_b_id) DO NOTHING
       RETURNING id, user_a_id, user_b_id, created_at`,
      [first, second],
    );

    if (inserted.rows[0]) {
      return mapFriendship(inserted.rows[0]);
    }

    const existing = await this.pool.query<FriendshipRow>(
      `SELECT id, user_a_id, user_b_id, created_at
       FROM friendships
       WHERE user_a_id = $1 AND user_b_id = $2`,
      [first, second],
    );
    return mapFriendship(existing.rows[0]!);
  }

  async deleteFriendship(userAId: string, userBId: string): Promise<boolean> {
    const [first, second] = canonicalPair(userAId, userBId);
    const result = await this.pool.query(
      `DELETE FROM friendships WHERE user_a_id = $1 AND user_b_id = $2`,
      [first, second],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async findFriendRequestById(requestId: string): Promise<FriendRequest | null> {
    try {
      const result = await this.pool.query<FriendRequestRow>(
        `SELECT id, requester_id, addressee_id, status, created_at, updated_at
         FROM friend_requests
         WHERE id = $1`,
        [requestId],
      );
      return result.rows[0] ? mapFriendRequest(result.rows[0]) : null;
    } catch (error) {
      if (isPgError(error, PG_INVALID_TEXT_REPRESENTATION)) {
        return null;
      }
      throw error;
    }
  }

  async findPendingRequestBetween(
    userAId: string,
    userBId: string,
  ): Promise<FriendRequest | null> {
    const result = await this.pool.query<FriendRequestRow>(
      `SELECT id, requester_id, addressee_id, status, created_at, updated_at
       FROM friend_requests
       WHERE status = 'PENDING'
         AND ((requester_id = $1 AND addressee_id = $2)
           OR (requester_id = $2 AND addressee_id = $1))
       LIMIT 1`,
      [userAId, userBId],
    );
    return result.rows[0] ? mapFriendRequest(result.rows[0]) : null;
  }

  async listFriendRequests(
    userId: string,
    filter: ListFriendRequestsFilter = {},
  ): Promise<FriendRequest[]> {
    const direction = filter.direction ?? "all";
    const conditions: string[] = [];
    const params: unknown[] = [userId];

    if (direction === "incoming") {
      conditions.push("addressee_id = $1");
    } else if (direction === "outgoing") {
      conditions.push("requester_id = $1");
    } else {
      conditions.push("(requester_id = $1 OR addressee_id = $1)");
    }

    if (filter.status !== undefined) {
      params.push(filter.status);
      conditions.push(`status = $${params.length}`);
    }

    const result = await this.pool.query<FriendRequestRow>(
      `SELECT id, requester_id, addressee_id, status, created_at, updated_at
       FROM friend_requests
       WHERE ${conditions.join(" AND ")}
       ORDER BY created_at DESC`,
      params,
    );
    return result.rows.map(mapFriendRequest);
  }

  async createFriendRequest(
    requesterId: string,
    addresseeId: string,
  ): Promise<FriendRequest> {
    try {
      const result = await this.pool.query<FriendRequestRow>(
        `INSERT INTO friend_requests (requester_id, addressee_id, status)
         VALUES ($1, $2, 'PENDING')
         RETURNING id, requester_id, addressee_id, status, created_at, updated_at`,
        [requesterId, addresseeId],
      );
      return mapFriendRequest(result.rows[0]!);
    } catch (error) {
      if (isPgError(error, PG_UNIQUE_VIOLATION) && error.constraint === PENDING_PAIR_INDEX) {
        throw new SocialError(
          409,
          "DUPLICATE_FRIEND_REQUEST",
          "A pending friend request between these users already exists",
        );
      }
      throw error;
    }
  }

  async updateFriendRequestStatus(
    requestId: string,
    status: FriendRequestStatus,
  ): Promise<FriendRequest | null> {
    try {
      const result = await this.pool.query<FriendRequestRow>(
        `UPDATE friend_requests
         SET status = $2, updated_at = now()
         WHERE id = $1
         RETURNING id, requester_id, addressee_id, status, created_at, updated_at`,
        [requestId, status],
      );
      return result.rows[0] ? mapFriendRequest(result.rows[0]) : null;
    } catch (error) {
      if (isPgError(error, PG_INVALID_TEXT_REPRESENTATION)) {
        return null;
      }
      throw error;
    }
  }

  async deleteFriendRequest(requestId: string): Promise<boolean> {
    try {
      const result = await this.pool.query(
        `DELETE FROM friend_requests WHERE id = $1`,
        [requestId],
      );
      return (result.rowCount ?? 0) > 0;
    } catch (error) {
      if (isPgError(error, PG_INVALID_TEXT_REPRESENTATION)) {
        return false;
      }
      throw error;
    }
  }

  async getUserStatus(userId: string): Promise<UserStatus | null> {
    const result = await this.pool.query<UserStatusRow>(
      `SELECT user_id, status, custom_status, updated_at
       FROM user_statuses
       WHERE user_id = $1`,
      [userId],
    );
    return result.rows[0] ? mapUserStatus(result.rows[0]) : null;
  }

  async getUserStatuses(userIds: string[]): Promise<Map<string, UserStatus>> {
    if (userIds.length === 0) {
      return new Map();
    }

    const result = await this.pool.query<UserStatusRow>(
      `SELECT user_id, status, custom_status, updated_at
       FROM user_statuses
       WHERE user_id = ANY($1::text[])`,
      [userIds],
    );

    const map = new Map<string, UserStatus>();
    for (const row of result.rows) {
      const mapped = mapUserStatus(row);
      map.set(mapped.userId, mapped);
    }
    return map;
  }

  async upsertUserStatus(
    userId: string,
    status: UserPresenceStatus,
    customStatus: string | null,
  ): Promise<UserStatus> {
    const result = await this.pool.query<UserStatusRow>(
      `INSERT INTO user_statuses (user_id, status, custom_status, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (user_id) DO UPDATE
         SET status = EXCLUDED.status,
             custom_status = EXCLUDED.custom_status,
             updated_at = now()
       RETURNING user_id, status, custom_status, updated_at`,
      [userId, status, customStatus],
    );
    return mapUserStatus(result.rows[0]!);
  }
}
