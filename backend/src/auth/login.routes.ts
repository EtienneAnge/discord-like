import express, { Router } from "express";
import { z } from "zod";
import { login } from "./login.service.js";
import { problem } from "./problem.js";
import type { TokenIssuer } from "./token.js";
import type { UserRepository } from "./users.js";

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});

export function loginRouter(users: UserRepository, tokens: TokenIssuer): Router {
  const router = Router();

  router.post("/login", express.json({ limit: "10kb" }), async (req, res) => {
    res.set("Cache-Control", "no-store");
    const result = loginSchema.safeParse(req.body);
    if (!result.success) return problem(res, 422, "Invalid data");

    const userId = await login(users, result.data.email, result.data.password);
    if (!userId) return problem(res, 401, "Invalid email or password");

    req.log.info({ userId }, "token issued");
    res.json({ token: tokens.issue(userId) });
  });

  return router;
}
