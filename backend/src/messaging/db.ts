import { Pool } from "pg";
import type { Logger } from "pino";

// Un pool garde quelques connexions ouvertes et les réutilise d'une requête à l'autre,
// au lieu d'ouvrir une connexion PostgreSQL (lente) à chaque requête HTTP.
export function createPool(connectionString: string, logger: Logger): Pool {
  const pool = new Pool({ connectionString });
  // Sans ce handler, la coupure d'une connexion inactive (redémarrage de PostgreSQL…)
  // ferait planter tout le processus Node.
  pool.on("error", (error) => {
    logger.error(error, "unexpected error on idle database connection");
  });
  return pool;
}
