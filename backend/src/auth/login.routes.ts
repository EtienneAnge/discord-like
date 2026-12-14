import express, { Router } from "express";
import { z } from "zod";
import { login } from "./login.service.js";
import type { LoginRateLimit } from "./loginRateLimit.js";
import type { AuthMetrics } from "./metrics.js";
import { problem } from "./problem.js";
import type { Sessions } from "./sessions.js";
import type { UserRepository } from "./users.js";

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});

export function loginRouter(
  users: UserRepository,
  sessions: Sessions,
  retryAfter: LoginRateLimit,
  metrics: AuthMetrics,
): Router {
  const router = Router();
  const count = (outcome: string) => metrics.loginAttempts.inc({ method: "password", outcome });

  router.post("/login", express.json({ limit: "10kb" }), async (req, res) => {
    res.set("Cache-Control", "no-store");
    const result = loginSchema.safeParse(req.body);
    if (!result.success) {
      count("invalid_input");
      return problem(res, 422, "Invalid data");
    }

    const email = result.data.email.toLowerCase();
    const wait = retryAfter(email);
    if (wait > 0) {
      count("rate_limited");
      req.log.warn("login rate limit reached");
      res.set("Retry-After", String(wait));
      return problem(res, 429, "Too many attempts, try again later");
    }

    const userId = await login(users, email, result.data.password);
    if (!userId) {
      count("invalid_credentials");
      return problem(res, 401, "Invalid email or password");
    }

    count("success");

    req.log.info({ userId }, "token issued");
    res.json(await sessions.start(userId));
  });

  return router;
}
