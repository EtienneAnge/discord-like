import type {
  FriendRequest,
  FriendRequestStatus,
  Friendship,
  ListFriendRequestsFilter,
  UserPresenceStatus,
  UserStatus,
} from "./social.types.js";

export interface ISocialRepository {
  areFriends(userAId: string, userBId: string): Promise<boolean>;
  listFriendships(userId: string): Promise<Friendship[]>;
  createFriendship(userAId: string, userBId: string): Promise<Friendship>;
  deleteFriendship(userAId: string, userBId: string): Promise<boolean>;

  findFriendRequestById(requestId: string): Promise<FriendRequest | null>;
  findPendingRequestBetween(
    userAId: string,
    userBId: string,
  ): Promise<FriendRequest | null>;
  listFriendRequests(
    userId: string,
    filter?: ListFriendRequestsFilter,
  ): Promise<FriendRequest[]>;
  createFriendRequest(
    requesterId: string,
    addresseeId: string,
  ): Promise<FriendRequest>;
  updateFriendRequestStatus(
    requestId: string,
    status: FriendRequestStatus,
  ): Promise<FriendRequest | null>;
  deleteFriendRequest(requestId: string): Promise<boolean>;

  getUserStatus(userId: string): Promise<UserStatus | null>;
  getUserStatuses(userIds: string[]): Promise<Map<string, UserStatus>>;
  upsertUserStatus(
    userId: string,
    status: UserPresenceStatus,
    customStatus: string | null,
  ): Promise<UserStatus>;
}
