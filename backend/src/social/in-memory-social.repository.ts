import { randomUUID } from "node:crypto";
import type { ISocialRepository } from "./social.repository.js";
import type {
  FriendRequest,
  FriendRequestStatus,
  Friendship,
  ListFriendRequestsFilter,
  UserPresenceStatus,
  UserStatus,
} from "./social.types.js";

function canonicalPair(userAId: string, userBId: string): [string, string] {
  return userAId < userBId ? [userAId, userBId] : [userBId, userAId];
}

function pairKey(userAId: string, userBId: string): string {
  const [first, second] = canonicalPair(userAId, userBId);
  return `${first}::${second}`;
}

export class InMemorySocialRepository implements ISocialRepository {
  private readonly friendships = new Map<string, Friendship>();
  private readonly friendRequests = new Map<string, FriendRequest>();
  private readonly statuses = new Map<string, UserStatus>();

  async areFriends(userAId: string, userBId: string): Promise<boolean> {
    return this.friendships.has(pairKey(userAId, userBId));
  }

  async listFriendships(userId: string): Promise<Friendship[]> {
    const result: Friendship[] = [];
    for (const friendship of this.friendships.values()) {
      if (friendship.userAId === userId || friendship.userBId === userId) {
        result.push({ ...friendship });
      }
    }
    return result.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async createFriendship(userAId: string, userBId: string): Promise<Friendship> {
    const key = pairKey(userAId, userBId);
    const existing = this.friendships.get(key);
    if (existing) {
      return { ...existing };
    }

    const [first, second] = canonicalPair(userAId, userBId);
    const friendship: Friendship = {
      id: randomUUID(),
      userAId: first,
      userBId: second,
      createdAt: new Date().toISOString(),
    };
    this.friendships.set(key, friendship);
    return { ...friendship };
  }

  async deleteFriendship(userAId: string, userBId: string): Promise<boolean> {
    return this.friendships.delete(pairKey(userAId, userBId));
  }

  async findFriendRequestById(requestId: string): Promise<FriendRequest | null> {
    const request = this.friendRequests.get(requestId);
    return request ? { ...request } : null;
  }

  async findPendingRequestBetween(
    userAId: string,
    userBId: string,
  ): Promise<FriendRequest | null> {
    for (const request of this.friendRequests.values()) {
      if (request.status !== "PENDING") {
        continue;
      }
      const samePair =
        (request.requesterId === userAId && request.addresseeId === userBId) ||
        (request.requesterId === userBId && request.addresseeId === userAId);
      if (samePair) {
        return { ...request };
      }
    }
    return null;
  }

  async listFriendRequests(
    userId: string,
    filter: ListFriendRequestsFilter = {},
  ): Promise<FriendRequest[]> {
    const direction = filter.direction ?? "all";
    const status = filter.status;
    const result: FriendRequest[] = [];

    for (const request of this.friendRequests.values()) {
      if (status && request.status !== status) {
        continue;
      }
      const isIncoming = request.addresseeId === userId;
      const isOutgoing = request.requesterId === userId;

      if (direction === "incoming" && !isIncoming) continue;
      if (direction === "outgoing" && !isOutgoing) continue;
      if (direction === "all" && !isIncoming && !isOutgoing) continue;

      result.push({ ...request });
    }

    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createFriendRequest(
    requesterId: string,
    addresseeId: string,
  ): Promise<FriendRequest> {
    const now = new Date().toISOString();
    const request: FriendRequest = {
      id: randomUUID(),
      requesterId,
      addresseeId,
      status: "PENDING",
      createdAt: now,
      updatedAt: now,
    };
    this.friendRequests.set(request.id, request);
    return { ...request };
  }

  async updateFriendRequestStatus(
    requestId: string,
    status: FriendRequestStatus,
  ): Promise<FriendRequest | null> {
    const request = this.friendRequests.get(requestId);
    if (!request) {
      return null;
    }
    const updated: FriendRequest = {
      ...request,
      status,
      updatedAt: new Date().toISOString(),
    };
    this.friendRequests.set(requestId, updated);
    return { ...updated };
  }

  async deleteFriendRequest(requestId: string): Promise<boolean> {
    return this.friendRequests.delete(requestId);
  }

  async getUserStatus(userId: string): Promise<UserStatus | null> {
    const status = this.statuses.get(userId);
    return status ? { ...status } : null;
  }

  async getUserStatuses(userIds: string[]): Promise<Map<string, UserStatus>> {
    const map = new Map<string, UserStatus>();
    for (const userId of userIds) {
      const found = this.statuses.get(userId);
      if (found) {
        map.set(userId, { ...found });
      }
    }
    return map;
  }

  async upsertUserStatus(
    userId: string,
    status: UserPresenceStatus,
    customStatus: string | null,
  ): Promise<UserStatus> {
    const record: UserStatus = {
      userId,
      status,
      customStatus,
      updatedAt: new Date().toISOString(),
    };
    this.statuses.set(userId, record);
    return { ...record };
  }

  clear(): void {
    this.friendships.clear();
    this.friendRequests.clear();
    this.statuses.clear();
  }
}
