import express from "express";
import cors from "cors";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import { googleRouter, type GoogleDependencies } from "./google.js";
import { loginRouter } from "./login.routes.js";
import { problem } from "./problem.js";
import { registerRouter } from "./register.routes.js";

export interface AppDependencies extends GoogleDependencies {
  logger: Logger;
  checkDatabase: () => Promise<void>;
}

export function createApp(deps: AppDependencies): express.Express {
  const app = express();

  app.use(
    pinoHttp({
      logger: deps.logger,
      redact: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]', "res.headers.location"],
      serializers: {
        req: (req: { url: string }) => ({ ...req, url: req.url.split("?")[0], query: undefined }),
      },
    }),
  );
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

  app.get("/auth/.well-known/jwks.json", (_req, res) => {
    res.json(deps.tokens.jwks);
  });
  app.use("/auth", registerRouter(deps.users));
  app.use("/auth", loginRouter(deps.users, deps.tokens));
  if (deps.config.GOOGLE_CLIENT_ID) app.use("/auth/google", googleRouter(deps));

  app.use((_req, res) => problem(res, 404, "Resource not found"));
  app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if ("type" in err && err.type === "entity.parse.failed") return problem(res, 400, "Malformed JSON");
    if ("type" in err && err.type === "entity.too.large") return problem(res, 413, "Body too large");
    req.log.error(err);
    problem(res, 500, "Internal server error");
  });

  return app;
}
