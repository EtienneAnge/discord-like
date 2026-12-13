import { STATUS_CODES } from "node:http";
import {
  Router,
  type ErrorRequestHandler,
  type RequestHandler,
  type Response,
} from "express";
import { ZodError } from "zod";
import { problem } from "../auth/problem.js";
import { SocialError } from "./social.errors.js";
import {
  batchStatusesQuerySchema,
  friendParamsSchema,
  friendRequestParamsSchema,
  listFriendRequestsQuerySchema,
  patchStatusBodySchema,
  putStatusBodySchema,
  sendFriendRequestBodySchema,
  userIdParamsSchema,
} from "./social.schemas.js";
import type { SocialService } from "./social.service.js";
import type { ListFriendRequestsFilter, UpdateStatusInput } from "./social.types.js";

function sendProblem(
  res: Response,
  status: number,
  code: string,
  detail: string,
  details?: unknown,
): void {
  const payload: Record<string, unknown> = {
    type: "about:blank",
    title: STATUS_CODES[status],
    status,
    detail,
    code,
  };
  if (details !== undefined) {
    payload.details = details;
  }
  res.status(status).type("application/problem+json").json(payload);
}

function getAuthenticatedUserId(res: Response): string {
  const userId = res.locals.userId;
  if (typeof userId !== "string" || userId.trim().length === 0) {
    throw new SocialError(
      401,
      "VALIDATION_ERROR",
      "Authenticated user ID is missing",
    );
  }
  return userId;
}

export const socialErrorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (err instanceof SocialError) {
    req.log?.warn(
      { code: err.code, statusCode: err.statusCode, message: err.message },
      "social domain error",
    );
    sendProblem(res, err.statusCode, err.code, err.message, err.details);
    return;
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    sendProblem(res, 400, "VALIDATION_ERROR", "Invalid request data", details);
    return;
  }

  next(err);
};

export function createFriendsRouter(
  service: SocialService,
  verifyJwt: RequestHandler,
): Router {
  const router = Router();
  router.use(verifyJwt);

  // GET /friends
  router.get("/", async (_req, res) => {
    const userId = getAuthenticatedUserId(res);
    const friends = await service.listFriends(userId);
    res.status(200).json({ friends });
  });

  // GET /friends/requests?direction=incoming|outgoing|all&status=PENDING|ACCEPTED|DECLINED|ALL
  router.get("/requests", async (req, res) => {
    const userId = getAuthenticatedUserId(res);
    const query = listFriendRequestsQuerySchema.parse(req.query);
    const filter: ListFriendRequestsFilter = {
      direction: query.direction,
      ...(query.status !== "ALL" ? { status: query.status } : {}),
    };
    const requests = await service.listFriendRequests(userId, filter);
    res.status(200).json({ requests });
  });

  // POST /friends/requests
  router.post("/requests", async (req, res) => {
    const userId = getAuthenticatedUserId(res);
    const { targetUserId } = sendFriendRequestBodySchema.parse(req.body);
    const request = await service.sendFriendRequest(userId, targetUserId);
    res.status(201).json({ request });
  });

  // POST /friends/requests/:requestId/accept
  router.post("/requests/:requestId/accept", async (req, res) => {
    const userId = getAuthenticatedUserId(res);
    const { requestId } = friendRequestParamsSchema.parse(req.params);
    const result = await service.acceptFriendRequest(userId, requestId);
    res.status(200).json(result);
  });

  // POST /friends/requests/:requestId/decline
  router.post("/requests/:requestId/decline", async (req, res) => {
    const userId = getAuthenticatedUserId(res);
    const { requestId } = friendRequestParamsSchema.parse(req.params);
    const request = await service.declineFriendRequest(userId, requestId);
    res.status(200).json({ request });
  });

  // DELETE /friends/requests/:requestId
  router.delete("/requests/:requestId", async (req, res) => {
    const userId = getAuthenticatedUserId(res);
    const { requestId } = friendRequestParamsSchema.parse(req.params);
    await service.cancelFriendRequest(userId, requestId);
    res.status(204).send();
  });

  // DELETE /friends/:friendId
  router.delete("/:friendId", async (req, res) => {
    const userId = getAuthenticatedUserId(res);
    const { friendId } = friendParamsSchema.parse(req.params);
    await service.removeFriend(userId, friendId);
    res.status(204).send();
  });

  router.use(socialErrorHandler);
  return router;
}

export function createStatusRouter(
  service: SocialService,
  verifyJwt: RequestHandler,
): Router {
  const router = Router();
  router.use(verifyJwt);

  // GET /status?userIds=id1,id2
  router.get("/", async (req, res) => {
    const { userIds } = batchStatusesQuerySchema.parse(req.query);
    const statuses = await service.getUserStatuses(userIds);
    res.status(200).json({ statuses });
  });

  // GET /status/me
  router.get("/me", async (_req, res) => {
    const userId = getAuthenticatedUserId(res);
    const status = await service.getUserStatus(userId);
    res.status(200).json(status);
  });

  // PUT /status/me
  router.put("/me", async (req, res) => {
    const userId = getAuthenticatedUserId(res);
    const body = putStatusBodySchema.parse(req.body);
    const updated = await service.updateUserStatus(userId, {
      status: body.status,
      customStatus: body.customStatus ?? null,
    });
    res.status(200).json(updated);
  });

  // PATCH /status/me
  router.patch("/me", async (req, res) => {
    const userId = getAuthenticatedUserId(res);
    const body = patchStatusBodySchema.parse(req.body);
    const input: UpdateStatusInput = {};
    if (body.status !== undefined) {
      input.status = body.status;
    }
    if (body.customStatus !== undefined) {
      input.customStatus = body.customStatus;
    }
    const updated = await service.updateUserStatus(userId, input);
    res.status(200).json(updated);
  });

  // GET /status/:userId
  router.get("/:userId", async (req, res) => {
    const { userId } = userIdParamsSchema.parse(req.params);
    const status = await service.getUserStatus(userId);
    res.status(200).json(status);
  });

  router.use(socialErrorHandler);
  return router;
}

export { problem };
