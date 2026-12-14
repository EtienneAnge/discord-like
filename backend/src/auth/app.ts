import express from "express";
import cors from "cors";
import helmet from "helmet";
import { createLocalJWKSet } from "jose";
import type { Logger } from "pino";
import { createVerifyJwt } from "../middlewares/verifyJwt.js";
import { metricsHandler, observability } from "../observability/http.js";
import type { Config } from "./config.js";
import { googleRouter } from "./google.js";
import { loginRouter } from "./login.routes.js";
import { createLoginRateLimit } from "./loginRateLimit.js";
import { createAuthMetrics, type AuthMetrics } from "./metrics.js";
import { problem } from "./problem.js";
import type { RefreshTokenStore } from "./refreshTokens.js";
import { registerRouter } from "./register.routes.js";
import { sessionRouter } from "./session.routes.js";
import { createSessions } from "./sessions.js";
import type { TokenIssuer } from "./token.js";
import type { UserRepository } from "./users.js";
import { usersRouter } from "./users.routes.js";

export interface AppDependencies {
  config: Config;
  users: UserRepository;
  tokens: TokenIssuer;
  refreshTokens: RefreshTokenStore;
  logger: Logger;
  checkDatabase: () => Promise<void>;
  // Optional so tests get a fresh, isolated registry
  metrics?: AuthMetrics;
}

export function createApp(deps: AppDependencies): express.Express {
  const app = express();
  const sessions = createSessions(deps.refreshTokens, deps.tokens, deps.config);
  const metrics = deps.metrics ?? createAuthMetrics();

  app.use(observability({ logger: deps.logger, metrics }));
  app.use(helmet());
  app.use(cors());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/ready", async (req, res) => {
    try {
      await deps.checkDatabase();
      res.json({ status: "ready" });
    } catch (error) {
      req.log.warn(error, "database not reachable");
      problem(res, 503, "Database not reachable");
    }
  });

  app.get("/metrics", metricsHandler(metrics));

  app.get("/auth/.well-known/jwks.json", (_req, res) => {
    res.json(deps.tokens.jwks);
  });
  app.use("/auth", registerRouter(deps.users, metrics));
  app.use("/auth", loginRouter(deps.users, sessions, createLoginRateLimit(deps.config), metrics));
  app.use("/auth", sessionRouter(sessions, metrics));
  app.use(
    "/users",
    usersRouter(
      deps.users,
      createVerifyJwt({
        keys: createLocalJWKSet(deps.tokens.jwks),
        issuer: deps.config.JWT_ISSUER,
        audience: deps.config.JWT_AUDIENCE,
      }),
    ),
  );
  if (deps.config.GOOGLE_CLIENT_ID) {
    app.use("/auth/google", googleRouter({ config: deps.config, users: deps.users, sessions, metrics }));
  }

  app.use((_req, res) => problem(res, 404, "Resource not found"));
  app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if ("type" in err && err.type === "entity.parse.failed") return problem(res, 400, "Malformed JSON");
    if ("type" in err && err.type === "entity.too.large") return problem(res, 413, "Body too large");
    req.log.error(err);
    problem(res, 500, "Internal server error");
  });

  return app;
}
