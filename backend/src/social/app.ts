import express, { type RequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import type { Logger } from "pino";
import { problem } from "../auth/problem.js";
import { metricsHandler, observability } from "../observability/http.js";
import { createMetrics, type Metrics } from "../observability/metrics.js";
import type { ISocialRepository } from "./social.repository.js";
import {
  createFriendsRouter,
  createStatusRouter,
  socialErrorHandler,
} from "./social.router.js";
import { SocialService } from "./social.service.js";

export interface SocialAppDependencies {
  repository: ISocialRepository;
  verifyJwt: RequestHandler;
  logger: Logger;
  checkDatabase: () => Promise<void>;
  metrics?: Metrics;
}

export function createApp(deps: SocialAppDependencies): express.Express {
  const app = express();
  const service = new SocialService(deps.repository);
  const metrics = deps.metrics ?? createMetrics("social");

  app.use(observability({ logger: deps.logger, metrics }));
  app.use(helmet());
  app.use(cors());
  app.use(express.json());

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

  app.use("/friends", createFriendsRouter(service, deps.verifyJwt));
  app.use("/status", createStatusRouter(service, deps.verifyJwt));

  app.use((_req, res) => problem(res, 404, "Resource not found"));
  app.use(socialErrorHandler);
  app.use(
    (
      err: Error,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if ("type" in err && err.type === "entity.parse.failed") {
        return problem(res, 400, "Malformed JSON");
      }
      if ("type" in err && err.type === "entity.too.large") {
        return problem(res, 413, "Body too large");
      }
      req.log.error(err);
      problem(res, 500, "Internal server error");
    },
  );

  return app;
}
