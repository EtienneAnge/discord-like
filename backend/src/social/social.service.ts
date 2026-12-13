import { SocialError } from "./social.errors.js";
import type { ISocialRepository } from "./social.repository.js";
import {
  CUSTOM_STATUS_MAX_LENGTH,
  DEFAULT_PRESENCE_STATUS,
  type FriendRequest,
  type Friendship,
  type FriendSummary,
  type ListFriendRequestsFilter,
  type UpdateStatusInput,
  type UserStatus,
} from "./social.types.js";

export class SocialService {
  private readonly repository: ISocialRepository;

  constructor(repository: ISocialRepository) {
    this.repository = repository;
  }

  async sendFriendRequest(
    requesterId: string,
    targetUserId: string,
  ): Promise<FriendRequest> {
    const normalizedRequester = requesterId.trim();
    const normalizedTarget = targetUserId.trim();

    if (!normalizedTarget) {
      throw new SocialError(
        400,
        "VALIDATION_ERROR",
        "Target user ID must not be empty",
      );
    }

    if (normalizedRequester === normalizedTarget) {
      throw new SocialError(
        400,
        "SELF_FRIEND_REQUEST",
        "You cannot send a friend request to yourself",
      );
    }

    const alreadyFriends = await this.repository.areFriends(
      normalizedRequester,
      normalizedTarget,
    );
    if (alreadyFriends) {
      throw new SocialError(
        409,
        "ALREADY_FRIENDS",
        "You are already friends with this user",
      );
    }

    const existingPending = await this.repository.findPendingRequestBetween(
      normalizedRequester,
      normalizedTarget,
    );
    if (existingPending) {
      const message =
        existingPending.requesterId === normalizedRequester
          ? "A pending friend request to this user already exists"
          : "This user has already sent you a pending friend request";
      throw new SocialError(409, "DUPLICATE_FRIEND_REQUEST", message, {
        existingRequestId: existingPending.id,
      });
    }

    return this.repository.createFriendRequest(
      normalizedRequester,
      normalizedTarget,
    );
  }

  async listFriendRequests(
    userId: string,
    filter?: ListFriendRequestsFilter,
  ): Promise<FriendRequest[]> {
    return this.repository.listFriendRequests(userId, filter);
  }

  async acceptFriendRequest(
    userId: string,
    requestId: string,
  ): Promise<{ request: FriendRequest; friendship: Friendship }> {
    const request = await this.repository.findFriendRequestById(requestId);
    if (!request) {
      throw new SocialError(
        404,
        "FRIEND_REQUEST_NOT_FOUND",
        "Friend request not found",
      );
    }

    if (request.addresseeId !== userId) {
      throw new SocialError(
        403,
        "FORBIDDEN_ACTION",
        "Only the recipient of a friend request can accept it",
      );
    }

    if (request.status !== "PENDING") {
      throw new SocialError(
        409,
        "FRIEND_REQUEST_ALREADY_RESOLVED",
        `Friend request has already been ${request.status.toLowerCase()}`,
      );
    }

    const updated = await this.repository.updateFriendRequestStatus(
      requestId,
      "ACCEPTED",
    );
    if (!updated) {
      throw new SocialError(
        404,
        "FRIEND_REQUEST_NOT_FOUND",
        "Friend request not found",
      );
    }

    const friendship = await this.repository.createFriendship(
      request.requesterId,
      request.addresseeId,
    );

    return { request: updated, friendship };
  }

  async declineFriendRequest(
    userId: string,
    requestId: string,
  ): Promise<FriendRequest> {
    const request = await this.repository.findFriendRequestById(requestId);
    if (!request) {
      throw new SocialError(
        404,
        "FRIEND_REQUEST_NOT_FOUND",
        "Friend request not found",
      );
    }

    if (request.addresseeId !== userId) {
      throw new SocialError(
        403,
        "FORBIDDEN_ACTION",
        "Only the recipient of a friend request can decline it",
      );
    }

    if (request.status !== "PENDING") {
      throw new SocialError(
        409,
        "FRIEND_REQUEST_ALREADY_RESOLVED",
        `Friend request has already been ${request.status.toLowerCase()}`,
      );
    }

    const updated = await this.repository.updateFriendRequestStatus(
      requestId,
      "DECLINED",
    );
    if (!updated) {
      throw new SocialError(
        404,
        "FRIEND_REQUEST_NOT_FOUND",
        "Friend request not found",
      );
    }

    return updated;
  }

  async cancelFriendRequest(userId: string, requestId: string): Promise<void> {
    const request = await this.repository.findFriendRequestById(requestId);
    if (!request) {
      throw new SocialError(
        404,
        "FRIEND_REQUEST_NOT_FOUND",
        "Friend request not found",
      );
    }

    if (request.requesterId !== userId) {
      throw new SocialError(
        403,
        "FORBIDDEN_ACTION",
        "Only the sender of a friend request can cancel it",
      );
    }

    if (request.status !== "PENDING") {
      throw new SocialError(
        409,
        "FRIEND_REQUEST_ALREADY_RESOLVED",
        `Friend request has already been ${request.status.toLowerCase()}`,
      );
    }

    await this.repository.deleteFriendRequest(requestId);
  }

  async listFriends(userId: string): Promise<FriendSummary[]> {
    const friendships = await this.repository.listFriendships(userId);
    if (friendships.length === 0) {
      return [];
    }

    const peerIds = friendships.map((friendship) =>
      friendship.userAId === userId ? friendship.userBId : friendship.userAId,
    );
    const statusesByUserId = await this.repository.getUserStatuses(peerIds);

    return friendships.map((friendship) => {
      const peerId =
        friendship.userAId === userId ? friendship.userBId : friendship.userAId;
      const peerStatus = statusesByUserId.get(peerId);

      return {
        userId: peerId,
        since: friendship.createdAt,
        status: peerStatus?.status ?? DEFAULT_PRESENCE_STATUS,
        customStatus: peerStatus?.customStatus ?? null,
        statusUpdatedAt: peerStatus?.updatedAt ?? null,
      };
    });
  }

  async removeFriend(userId: string, friendId: string): Promise<void> {
    const normalizedFriendId = friendId.trim();
    if (userId === normalizedFriendId) {
      throw new SocialError(
        400,
        "SELF_FRIEND_REMOVAL",
        "You cannot remove yourself as a friend",
      );
    }

    const removed = await this.repository.deleteFriendship(
      userId,
      normalizedFriendId,
    );
    if (!removed) {
      throw new SocialError(
        404,
        "FRIENDSHIP_NOT_FOUND",
        "Friendship not found",
      );
    }
  }

  async getUserStatus(userId: string): Promise<UserStatus> {
    const existing = await this.repository.getUserStatus(userId);
    if (existing) {
      return existing;
    }

    return {
      userId,
      status: DEFAULT_PRESENCE_STATUS,
      customStatus: null,
      updatedAt: null,
    };
  }

  async getUserStatuses(userIds: string[]): Promise<UserStatus[]> {
    const uniqueIds = Array.from(
      new Set(userIds.map((id) => id.trim()).filter((id) => id.length > 0)),
    );
    if (uniqueIds.length === 0) {
      return [];
    }

    const stored = await this.repository.getUserStatuses(uniqueIds);
    return uniqueIds.map((userId) => {
      const existing = stored.get(userId);
      if (existing) {
        return existing;
      }
      return {
        userId,
        status: DEFAULT_PRESENCE_STATUS,
        customStatus: null,
        updatedAt: null,
      };
    });
  }

  async updateUserStatus(
    userId: string,
    input: UpdateStatusInput,
  ): Promise<UserStatus> {
    const existing = await this.getUserStatus(userId);
    const nextStatus = input.status ?? existing.status;

    let nextCustomStatus: string | null = existing.customStatus;
    if (input.customStatus !== undefined) {
      if (input.customStatus === null) {
        nextCustomStatus = null;
      } else {
        const trimmed = input.customStatus.trim();
        if (trimmed.length > CUSTOM_STATUS_MAX_LENGTH) {
          throw new SocialError(
            400,
            "VALIDATION_ERROR",
            `Custom status must be at most ${CUSTOM_STATUS_MAX_LENGTH} characters`,
          );
        }
        nextCustomStatus = trimmed.length === 0 ? null : trimmed;
      }
    }

    return this.repository.upsertUserStatus(
      userId,
      nextStatus,
      nextCustomStatus,
    );
  }
}
