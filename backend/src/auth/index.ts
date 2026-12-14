import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { createLogger } from "../observability/logger.js";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createAuthMetrics } from "./metrics.js";
import { postgresRefreshTokens } from "./refreshTokens.js";
import { createTokenIssuer } from "./token.js";
import { postgresUsers } from "./users.js";

const config = loadConfig();
const logger = createLogger("auth", config.LOG_LEVEL);
const pool = new Pool({ connectionString: config.DATABASE_URL });
pool.on("error", (error) => logger.error(error, "idle database connection error"));

const app = createApp({
  config,
  logger,
  metrics: createAuthMetrics({ collectProcessMetrics: true }),
  users: postgresUsers(pool),
  refreshTokens: postgresRefreshTokens(pool),
  tokens: createTokenIssuer(config, readFileSync(config.PRIVATE_KEY_PATH, "utf8")),
  checkDatabase: async () => {
    await pool.query("SELECT 1");
  },
});

const server = app.listen(config.PORT, (error) => {
  if (error) {
    logger.fatal(error, "failed to start");
    process.exit(1);
  }
  logger.info({ port: config.PORT }, "auth service listening");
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
