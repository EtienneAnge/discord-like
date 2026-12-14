import express from "express";
import cors from "cors";
import helmet from "helmet";
import type { Logger } from "pino";
import { metricsHandler, observability } from "../observability/http.js";
import { createMetrics, type Metrics } from "../observability/metrics.js";

export interface AppDependencies {
  logger: Logger;
  // Lève une erreur si la base de données ne répond pas.
  checkDatabase: () => Promise<void>;
  // Optionnel : les tests reçoivent ainsi un registre de métriques neuf et isolé.
  metrics?: Metrics;
}

// L'application reçoit ses dépendances en paramètre au lieu de les créer elle-même :
// les tests peuvent ainsi lui passer des versions de test (logger muet, fausse base…).
export function createApp({ logger, checkDatabase, metrics = createMetrics("messaging") }: AppDependencies): express.Express {
  const app = express();

  // En premier : identifiant de corrélation, log et compteur pour chaque requête.
  app.use(observability({ logger, metrics }));

  app.use(helmet());
  app.use(cors());
  app.use(express.json());

  // Liveness : le processus tourne. S'il ne répond plus, l'orchestrateur le redémarre.
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Readiness : le service peut traiter des requêtes (la base répond).
  // Sinon, le load balancer arrête de lui envoyer du trafic, sans le redémarrer.
  app.get("/ready", async (req, res) => {
    try {
      await checkDatabase();
      res.json({ status: "ready" });
    } catch (error) {
      req.log.warn(error, "database not reachable");
      res.status(503).json({ status: "unavailable" });
    }
  });

  // Métriques Prometheus, lues depuis le réseau Docker (la gateway ne les expose pas).
  app.get("/metrics", metricsHandler(metrics));

  return app;
}
