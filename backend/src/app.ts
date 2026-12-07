import express from "express";
import cors from "cors";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import swaggerUi from "swagger-ui-express";
import { communityRouter } from "./communities.js";
import { channelRouter } from "./channels.js";
import { generateOpenApi } from "./openapi.js";

export const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(pinoHttp());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

// app.use("/auth", authRouter);
app.use("/communities", communityRouter);
app.use(channelRouter); // /communities/:id/channels and /channels/:id

// API docs
const openApiDoc = generateOpenApi();
app.get("/openapi.json", (_req, res) => {
  res.json(openApiDoc);
});
app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiDoc));

// Error handler : toujours en dernier
app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  req.log.error(err);
  res.status(500).json({ error: "Internal server error" });
});
