import { describe, expect, it, vi } from "vitest";
import {
  PostgresSocialRepository,
  type QueryExecutor,
} from "./postgres-social.repository.js";
import { SocialError } from "./social.errors.js";

function createMockPool() {
  const query = vi.fn();
  const pool: QueryExecutor = { query };
  return { pool, query };
}

describe("PostgresSocialRepository", () => {
  it("normalizes user pairs alphabetically when checking, creating and deleting friendships", async () => {
    const { pool, query } = createMockPool();
    const repository = new PostgresSocialRepository(pool);
    const createdAt = new Date("2026-12-13T10:00:00.000Z");

    query.mockResolvedValueOnce({ rows: [{ exists: true }], rowCount: 1 });
    expect(await repository.areFriends("zoe", "alice")).toBe(true);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("FROM friendships"), [
      "alice",
      "zoe",
    ]);

    query.mockResolvedValueOnce({
      rows: [{ id: "f-1", user_a_id: "alice", user_b_id: "zoe", created_at: createdAt }],
      rowCount: 1,
    });
    const created = await repository.createFriendship("zoe", "alice");
    expect(created).toEqual({
      id: "f-1",
      userAId: "alice",
      userBId: "zoe",
      createdAt: "2026-12-13T10:00:00.000Z",
    });
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining("ON CONFLICT (user_a_id, user_b_id) DO NOTHING"),
      ["alice", "zoe"],
    );

    query.mockResolvedValueOnce({ rows: [], rowCount: 1 });
    expect(await repository.deleteFriendship("zoe", "alice")).toBe(true);
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining("DELETE FROM friendships"),
      ["alice", "zoe"],
    );
  });

  it("returns the existing friendship row when ON CONFLICT DO NOTHING inserts nothing", async () => {
    const { pool, query } = createMockPool();
    const repository = new PostgresSocialRepository(pool);
    const createdAt = new Date("2026-12-13T09:00:00.000Z");

    query.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    query.mockResolvedValueOnce({
      rows: [{ id: "f-existing", user_a_id: "alice", user_b_id: "bob", created_at: createdAt }],
      rowCount: 1,
    });

    const friendship = await repository.createFriendship("bob", "alice");
    expect(friendship.id).toBe("f-existing");
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("maps concurrent pending-request unique violation (23505) to SocialError 409", async () => {
    const { pool, query } = createMockPool();
    const repository = new PostgresSocialRepository(pool);

    query.mockRejectedValueOnce({
      code: "23505",
      constraint: "friend_requests_unique_pending_pair_idx",
    });

    await expect(repository.createFriendRequest("alice", "bob")).rejects.toMatchObject({
      name: "SocialError",
      statusCode: 409,
      code: "DUPLICATE_FRIEND_REQUEST",
    } satisfies Partial<SocialError>);
  });

  it("returns null/false instead of throwing on invalid UUID syntax (22P02)", async () => {
    const { pool, query } = createMockPool();
    const repository = new PostgresSocialRepository(pool);

    query.mockRejectedValueOnce({ code: "22P02" });
    expect(await repository.findFriendRequestById("not-a-uuid")).toBeNull();

    query.mockRejectedValueOnce({ code: "22P02" });
    expect(await repository.updateFriendRequestStatus("not-a-uuid", "ACCEPTED")).toBeNull();

    query.mockRejectedValueOnce({ code: "22P02" });
    expect(await repository.deleteFriendRequest("not-a-uuid")).toBe(false);
  });

  it("builds filtered SQL queries for listFriendRequests", async () => {
    const { pool, query } = createMockPool();
    const repository = new PostgresSocialRepository(pool);

    query.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await repository.listFriendRequests("alice", {
      direction: "incoming",
      status: "PENDING",
    });

    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining("WHERE addressee_id = $1 AND status = $2"),
      ["alice", "PENDING"],
    );
  });

  it("loads user statuses in a single batch query and skips querying on empty input", async () => {
    const { pool, query } = createMockPool();
    const repository = new PostgresSocialRepository(pool);

    const empty = await repository.getUserStatuses([]);
    expect(empty.size).toBe(0);
    expect(query).not.toHaveBeenCalled();

    const updatedAt = new Date("2026-12-13T10:30:00.000Z");
    query.mockResolvedValueOnce({
      rows: [
        {
          user_id: "alice",
          status: "ONLINE",
          custom_status: "Coding",
          updated_at: updatedAt,
        },
      ],
      rowCount: 1,
    });

    const statuses = await repository.getUserStatuses(["alice", "bob"]);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("WHERE user_id = ANY($1::text[])"),
      [["alice", "bob"]],
    );
    expect(statuses.get("alice")).toEqual({
      userId: "alice",
      status: "ONLINE",
      customStatus: "Coding",
      updatedAt: "2026-12-13T10:30:00.000Z",
    });
    expect(statuses.has("bob")).toBe(false);
  });

  it("upserts user status and maps timestamps to ISO strings", async () => {
    const { pool, query } = createMockPool();
    const repository = new PostgresSocialRepository(pool);
    const updatedAt = new Date("2026-12-13T10:45:00.000Z");

    query.mockResolvedValueOnce({
      rows: [
        {
          user_id: "alice",
          status: "DND",
          custom_status: "In class",
          updated_at: updatedAt,
        },
      ],
      rowCount: 1,
    });

    const saved = await repository.upsertUserStatus("alice", "DND", "In class");
    expect(saved).toEqual({
      userId: "alice",
      status: "DND",
      customStatus: "In class",
      updatedAt: "2026-12-13T10:45:00.000Z",
    });
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining("ON CONFLICT (user_id) DO UPDATE"),
      ["alice", "DND", "In class"],
    );
  });
});
