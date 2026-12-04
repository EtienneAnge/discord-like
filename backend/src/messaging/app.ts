import express from "express";
import cors from "cors";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";

export interface AppDependencies {
  logger: Logger;
}

// L'application reçoit ses dépendances en paramètre au lieu de les créer elle-même :
// les tests peuvent ainsi lui passer des versions de test (logger muet, fausse base…).
export function createApp({ logger }: AppDependencies): express.Express {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json());
  app.use(
    pinoHttp({
      logger,
      // Le health check est appelé toutes les quelques secondes (Docker, load balancer) :
      // on ne le journalise pas pour ne pas noyer les vrais logs.
      autoLogging: { ignore: (req) => req.url === "/health" },
    }),
  );

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  return app;
}
