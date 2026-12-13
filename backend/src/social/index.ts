import { Pool } from "pg";
import { pino } from "pino";
import { createVerifyJwt } from "../middlewares/verifyJwt.js";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { PostgresSocialRepository } from "./postgres-social.repository.js";

const config = loadConfig();
const logger = pino({ level: config.LOG_LEVEL }).child({ service: "social" });
const pool = new Pool({ connectionString: config.DATABASE_URL });
pool.on("error", (error) => logger.error(error, "idle database connection error"));

const app = createApp({
  logger,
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
