import express, { Router } from "express";
import { z } from "zod";
import type { AuthMetrics } from "./metrics.js";
import { problem } from "./problem.js";
import { register } from "./register.service.js";
import { EmailAlreadyUsedError, type UserRepository } from "./users.js";

// Ce qu'on accepte dans le corps de la requête
const registerSchema = z.object({
  username: z.string().min(3).max(32),
  email: z.email().max(254),
  password: z.string().min(8).max(128),
});

export function registerRouter(users: UserRepository, metrics: AuthMetrics): Router {
  const router = Router();

  router.post("/register", express.json({ limit: "10kb" }), async (req, res, next) => {
    // 1. On vérifie que le corps est valide, sans lancer d'erreur
    const result = registerSchema.safeParse(req.body);
    if (!result.success) {
      metrics.registrations.inc({ outcome: "invalid_input" });
      problem(res, 422, "Invalid data");
      return;
    }

    const { username, email, password } = result.data;

    try {
      // 2. On appelle le service, puis on répond 201 (créé)
      const user = await register(users, username, email, password);
      metrics.registrations.inc({ outcome: "success" });
      req.log.info({ userId: user.id }, "user registered");
      res.status(201).json(user);
    } catch (error) {
      // 3. Email déjà pris : 409, sinon on passe l'erreur au gestionnaire d'Etienne
      if (error instanceof EmailAlreadyUsedError) {
        metrics.registrations.inc({ outcome: "email_taken" });
        problem(res, 409, "Email already used");
        return;
      }
      next(error);
    }
  });

  return router;
}
