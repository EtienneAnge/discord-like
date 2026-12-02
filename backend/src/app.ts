import express from "express";
import cors from "cors";
import helmet from "helmet";
import { pinoHttp } from "pino-http";

export const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(pinoHttp());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

// app.use("/auth", authRouter);

// Error handler : toujours en dernier
app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  req.log.error(err);
  res.status(500).json({ error: "Internal server error" });
});
