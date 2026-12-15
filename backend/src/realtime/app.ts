import express from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { problem } from "../auth/problem.js";
import { notFoundHandler } from "../messaging/errors.js";
import { metricsHandler, observability } from "../observability/http.js";
import type { Metrics } from "../observability/metrics.js";

export interface AppDependencies {
  logger: Logger;
  metrics: Metrics;
  // true quand l'abonnement à Redis fonctionne.
  isRedisReady: () => boolean;
}

// La partie HTTP classique du service : santé et métriques. Le WebSocket (/ws) est branché
// sur le même serveur HTTP par websocket.ts.
export function createApp({ logger, metrics, isRedisReady }: AppDependencies): express.Express {
  const app = express();

  app.use(observability({ logger, metrics }));
  app.use(helmet());

  // Liveness : le processus tourne.
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Readiness : sans Redis, realtime ne reçoit aucun événement. Le load balancer arrête alors
  // de lui envoyer de nouvelles connexions, sans le redémarrer.
  app.get("/ready", (req, res) => {
    if (isRedisReady()) {
      res.json({ status: "ready" });
      return;
    }
    req.log.warn("redis not reachable");
    problem(res, 503, "Redis not reachable");
  });

  // Métriques Prometheus, lues depuis le réseau Docker (la gateway ne les expose pas).
  app.get("/metrics", metricsHandler(metrics));

  app.use(notFoundHandler);

  return app;
}
