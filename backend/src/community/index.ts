import { Pool } from "pg";
import { createVerifyJwt } from "../middlewares/verifyJwt.js";
import { createLogger } from "../observability/logger.js";
import { createMetrics } from "../observability/metrics.js";
import { createApp } from "./app.js";
import { channelStore } from "./channels.js";
import { communityStore } from "./communities.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const logger = createLogger("community", config.LOG_LEVEL);
const pool = new Pool({ connectionString: config.DATABASE_URL });
pool.on("error", (err) => logger.error(err, "idle database connection error"));

const app = createApp({
  logger,
  metrics: createMetrics("community", { collectProcessMetrics: true }),
  communities: communityStore(pool),
  channels: channelStore(pool),
  // Tokens are checked locally with the auth service public keys: no call to auth per request
  verifyJwt: createVerifyJwt({
    jwksUrl: config.AUTH_JWKS_URL,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
  }),
  checkDatabase: async () => {
    await pool.query("SELECT 1");
  },
});

const server = app.listen(config.PORT, (err) => {
  if (err) {
    logger.fatal(err, "failed to start");
    process.exit(1);
  }
  logger.info({ port: config.PORT }, "community service listening");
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
