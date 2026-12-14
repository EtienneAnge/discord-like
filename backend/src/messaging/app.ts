import express from "express";
import cors from "cors";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";

export interface AppDependencies {
  logger: Logger;
  // Lève une erreur si la base de données ne répond pas.
  checkDatabase: () => Promise<void>;
}

const HEALTH_ROUTES = new Set(["/health", "/ready"]);

// L'application reçoit ses dépendances en paramètre au lieu de les créer elle-même :
// les tests peuvent ainsi lui passer des versions de test (logger muet, fausse base…).
export function createApp({ logger, checkDatabase }: AppDependencies): express.Express {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json());
  app.use(
    pinoHttp({
      logger,
      // Les health checks sont appelés toutes les quelques secondes (Docker, load balancer) :
      // on ne les journalise pas pour ne pas noyer les vrais logs.
      autoLogging: { ignore: (req) => HEALTH_ROUTES.has(req.url ?? "") },
    }),
  );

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

  return app;
}
