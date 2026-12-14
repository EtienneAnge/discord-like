import { Pool } from "pg";
import { createVerifyJwt } from "../middlewares/verifyJwt.js";
import { createLogger } from "../observability/logger.js";
import { createMetrics } from "../observability/metrics.js";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { PostgresSocialRepository } from "./postgres-social.repository.js";

const config = loadConfig();
const logger = createLogger("social", config.LOG_LEVEL);
const pool = new Pool({ connectionString: config.DATABASE_URL });
pool.on("error", (error) => logger.error(error, "idle database connection error"));

const app = createApp({
  logger,
  metrics: createMetrics("social", { collectProcessMetrics: true }),
  repository: new PostgresSocialRepository(pool),
  verifyJwt: createVerifyJwt({
    jwksUrl: config.AUTH_JWKS_URL,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
  }),
  checkDatabase: async () => {
    await pool.query("SELECT 1");
  },
});

const server = app.listen(config.PORT, (error) => {
  if (error) {
    logger.fatal(error, "failed to start");
    process.exit(1);
  }
  logger.info({ port: config.PORT }, "social service listening");
});

function shutdown(signal: NodeJS.Signals) {
  logger.info({ signal }, "shutting down");
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
