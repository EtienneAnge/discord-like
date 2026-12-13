import { z } from "zod";
import {
  CUSTOM_STATUS_MAX_LENGTH,
  FRIEND_REQUEST_STATUSES,
  USER_PRESENCE_STATUSES,
} from "./social.types.js";

const userIdSchema = z
  .string()
  .trim()
  .min(1, "User ID must not be empty")
  .max(128, "User ID is too long");

const requestIdSchema = z
  .string()
  .trim()
  .min(1, "Request ID must not be empty")
  .max(128, "Request ID is too long");

export const sendFriendRequestBodySchema = z.object({
  targetUserId: userIdSchema,
});

export const friendRequestParamsSchema = z.object({
  requestId: requestIdSchema,
});

export const friendParamsSchema = z.object({
  friendId: userIdSchema,
});

export const listFriendRequestsQuerySchema = z.object({
  direction: z.enum(["incoming", "outgoing", "all"]).default("all"),
  status: z.enum([...FRIEND_REQUEST_STATUSES, "ALL"]).default("PENDING"),
});

const customStatusSchema = z
  .string()
  .trim()
  .max(
    CUSTOM_STATUS_MAX_LENGTH,
    `Custom status must be at most ${CUSTOM_STATUS_MAX_LENGTH} characters`,
  )
  .nullable();

export const putStatusBodySchema = z.object({
  status: z.enum(USER_PRESENCE_STATUSES),
  customStatus: customStatusSchema.optional(),
});

export const patchStatusBodySchema = z
  .object({
    status: z.enum(USER_PRESENCE_STATUSES).optional(),
    customStatus: customStatusSchema.optional(),
  })
  .refine(
    (data) => data.status !== undefined || data.customStatus !== undefined,
    {
      message: "At least one of 'status' or 'customStatus' must be provided",
    },
  );

export const userIdParamsSchema = z.object({
  userId: userIdSchema,
});

export const batchStatusesQuerySchema = z.object({
  userIds: z
    .string()
    .trim()
    .min(1, "Query parameter 'userIds' must contain at least one user ID")
    .transform((raw) =>
      raw
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id.length > 0),
    )
    .refine((ids) => ids.length >= 1, {
      message: "Query parameter 'userIds' must contain at least one user ID",
    })
    .refine((ids) => ids.length <= 100, {
      message: "A maximum of 100 user IDs can be queried at once",
    }),
});
