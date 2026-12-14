import express, { Router, type RequestHandler } from "express";
import { z } from "zod";
import { problem } from "./problem.js";
import type { UserRepository } from "./users.js";

const patchSchema = z.strictObject({
  username: z.string().min(3).max(32).optional(),
  avatarUrl: z.url({ protocol: /^https$/ }).max(2048).nullable().optional(),
});
const idSchema = z.uuid();

export function usersRouter(users: UserRepository, verify: RequestHandler): Router {
  const router = Router();

  router.get("/me", verify, async (_req, res) => {
    res.set("Cache-Control", "no-store");
    const profile = await users.findProfile(res.locals.userId);
    if (!profile) return problem(res, 404, "User not found");
    res.json(profile);
  });

  router.patch(
    "/me",
    verify,
    express.json({ type: ["application/json", "application/merge-patch+json"], limit: "10kb" }),
    async (req, res) => {
      res.set("Cache-Control", "no-store");
      const result = patchSchema.safeParse(req.body);
      if (!result.success) return problem(res, 422, "Invalid data");

      const profile = await users.updateProfile(res.locals.userId, result.data);
      if (!profile) return problem(res, 404, "User not found");
      res.json(profile);
    },
  );

  router.get("/:id", verify, async (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    const profile = id.success ? await users.findProfile(id.data) : null;
    if (!profile) return problem(res, 404, "User not found");
    res.json({ id: profile.id, username: profile.username, avatarUrl: profile.avatarUrl });
  });

  return router;
}
