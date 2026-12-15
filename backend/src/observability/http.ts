import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Router, type Request, type RequestHandler } from "express";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import type { Metrics } from "./metrics.js";

export const REQUEST_ID_HEADER = "x-request-id";

// An incoming id is reused only if it looks like an id: a client could otherwise inject
// newlines or fake JSON into our logs, or send a huge value.
const VALID_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

// Remembers the id of the request being handled, so that a call to another service can forward it
// without passing it through every function.
const requestContext = new AsyncLocalStorage<string>();

// Header to add to calls made to other services. Empty outside an HTTP request (e.g. WebSocket).
export function requestIdHeader(): Record<string, string> {
  const id = requestContext.getStore();
  return id ? { [REQUEST_ID_HEADER]: id } : {};
}

// Not logged nor counted: called every few seconds by Docker / Prometheus.
const PROBE_ROUTES = new Set(["/health", "/ready", "/metrics"]);

function requestId(req: IncomingMessage): string {
  const incoming = req.headers[REQUEST_ID_HEADER];
  return typeof incoming === "string" && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();
}

function pathOf(url: string | undefined): string {
  return (url ?? "").split("?")[0]!;
}

// The Express pattern of the matched route ("/communities/:id"), known only once routing is done.
function routeOf(req: Request): string {
  return req.route ? `${req.baseUrl}${req.route.path}` : "unmatched";
}

// Follows the severity of the outcome: a 5xx is our bug (error), a 4xx is the client's (warn).
function levelFor(_req: IncomingMessage, res: ServerResponse, error?: Error) {
  if (error || res.statusCode >= 500) return "error";
  if (res.statusCode >= 400) return "warn";
  return "info";
}

export interface ObservabilityOptions {
  logger: Logger;
  metrics: Metrics;
}

// To mount first: every request gets a correlation id, a log line and a count.
export function observability({ logger, metrics }: ObservabilityOptions): Router {
  const router = Router();

  router.use(
    pinoHttp({
      logger,
      // The correlation id: taken from the gateway (or the caller), sent back in the response,
      // and present in every line logged with req.log during the request.
      genReqId: (req, res) => {
        const id = requestId(req);
        res.setHeader(REQUEST_ID_HEADER, id);
        return id;
      },
      customAttributeKeys: { reqId: "requestId" },
      // req.log lines carry only requestId; the full req/res goes on the "request completed" line
      quietReqLogger: true,
      customLogLevel: levelFor,
      autoLogging: { ignore: (req) => PROBE_ROUTES.has(pathOf(req.url)) },
      // Only what is needed: no headers (tokens, cookies), no query string (OAuth codes…),
      // no IP or user agent (personal data), no body.
      serializers: {
        req: (req: { method: string; url: string }) => ({ method: req.method, path: pathOf(req.url) }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  router.use((req, _res, next) => requestContext.run(String(req.id), next));

  router.use((req, res, next) => {
    if (PROBE_ROUTES.has(req.path)) return next();
    const stopTimer = metrics.httpRequestDuration.startTimer();
    res.on("finish", () => {
      const labels = { method: req.method, route: routeOf(req), status_code: String(res.statusCode) };
      metrics.httpRequests.inc(labels);
      stopTimer(labels);
    });
    next();
  });

  return router;
}

// Prometheus endpoint. Meant to be scraped inside the Docker network: the gateway does not route it.
export function metricsHandler(metrics: Metrics): RequestHandler {
  return async (_req, res) => {
    res.type(metrics.registry.contentType).send(await metrics.registry.metrics());
  };
}
