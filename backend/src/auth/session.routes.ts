import express, { Router } from "express";
import { z } from "zod";
import { problem } from "./problem.js";
import type { Sessions } from "./sessions.js";

const refreshSchema = z.object({
  grant_type: z.literal("refresh_token"),
  refresh_token: z.string().min(1).max(256),
});
const revokeSchema = z.object({ refresh_token: z.string().min(1).max(256) });

export function sessionRouter(sessions: Sessions): Router {
  const router = Router();

  router.post("/token", express.json({ limit: "10kb" }), async (req, res) => {
    res.set("Cache-Control", "no-store");
    const result = refreshSchema.safeParse(req.body);
    if (!result.success) return problem(res, 422, "Invalid data");

    const outcome = await sessions.refresh(result.data.refresh_token);
    if (outcome === "reused") {
      req.log.warn("refresh token reused, session revoked");
      return problem(res, 401, "Invalid refresh token");
    }
    if (!outcome) return problem(res, 401, "Invalid refresh token");

    req.log.info({ userId: outcome.userId }, "token refreshed");
    res.json(outcome.pair);
  });

  router.post("/revoke", express.json({ limit: "10kb" }), async (req, res) => {
    res.set("Cache-Control", "no-store");
    const result = revokeSchema.safeParse(req.body);
    if (!result.success) return problem(res, 422, "Invalid data");

    await sessions.revoke(result.data.refresh_token);
    res.status(200).end();
  });

  return router;
}
