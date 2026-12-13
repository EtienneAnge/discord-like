export const USER_PRESENCE_STATUSES = [
  "ONLINE",
  "IDLE",
  "DND",
  "OFFLINE",
] as const;

export type UserPresenceStatus = (typeof USER_PRESENCE_STATUSES)[number];

export const DEFAULT_PRESENCE_STATUS: UserPresenceStatus = "OFFLINE";
export const CUSTOM_STATUS_MAX_LENGTH = 128;

export interface UserStatus {
  userId: string;
  status: UserPresenceStatus;
  customStatus: string | null;
  updatedAt: string | null;
}

export const FRIEND_REQUEST_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "DECLINED",
] as const;

export type FriendRequestStatus = (typeof FRIEND_REQUEST_STATUSES)[number];
export type FriendRequestDirection = "incoming" | "outgoing" | "all";

export interface FriendRequest {
  id: string;
  requesterId: string;
  addresseeId: string;
  status: FriendRequestStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Friendship {
  id: string;
  userAId: string;
  userBId: string;
  createdAt: string;
}

export interface FriendSummary {
  userId: string;
  since: string;
  status: UserPresenceStatus;
  customStatus: string | null;
  statusUpdatedAt: string | null;
}

export interface UpdateStatusInput {
  status?: UserPresenceStatus | undefined;
  customStatus?: string | null | undefined;
}

export interface ListFriendRequestsFilter {
  direction?: FriendRequestDirection | undefined;
  status?: FriendRequestStatus | undefined;
}
