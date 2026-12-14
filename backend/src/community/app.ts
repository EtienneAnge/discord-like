import express, { type RequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import type { Logger } from "pino";
import swaggerUi from "swagger-ui-express";
import { problem } from "../auth/problem.js";
import { metricsHandler, observability } from "../observability/http.js";
import { createMetrics, type Metrics } from "../observability/metrics.js";
import { channelRouter, type ChannelStore } from "./channels.js";
import { communityRouter, type CommunityStore } from "./communities.js";
import { generateOpenApi } from "./openapi.js";

export interface AppDependencies {
  logger: Logger;
  communities: CommunityStore;
  channels: ChannelStore;
  verifyJwt: RequestHandler;
  checkDatabase: () => Promise<void>;
  // Optional so tests get a fresh, isolated registry
  metrics?: Metrics;
}

export function createApp(deps: AppDependencies): express.Express {
  const app = express();

  const metrics = deps.metrics ?? createMetrics("community");

  app.use(observability({ logger: deps.logger, metrics }));
  app.use(helmet());
  app.use(cors());
  app.use(express.json());

  // Liveness: the process is up
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  // Readiness: the process can serve requests (database reachable)
  app.get("/ready", async (req, res) => {
    try {
      await deps.checkDatabase();
      res.json({ status: "ready" });
    } catch (err) {
      req.log.warn(err, "database not reachable");
      problem(res, 503, "Database not reachable");
    }
  });

  app.get("/metrics", metricsHandler(metrics));

  // API docs
  const openApiDoc = generateOpenApi();
  app.get("/openapi.json", (_req, res) => {
    res.json(openApiDoc);
  });
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiDoc));

  // Every route below needs a valid JWT from the auth service
  app.use(["/communities", "/channels"], deps.verifyJwt);
  app.use("/communities", communityRouter(deps.communities));
  app.use(channelRouter(deps.communities, deps.channels)); // /communities/:id/channels and /channels/:id

  app.use((_req, res) => problem(res, 404, "Resource not found"));
  app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if ("type" in err && err.type === "entity.parse.failed") return problem(res, 400, "Malformed JSON");
    req.log.error(err);
    problem(res, 500, "Internal server error");
  });

  return app;
}
