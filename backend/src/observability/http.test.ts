import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { metricsHandler, observability } from "./http.js";
import { createLogger, serializeError } from "./logger.js";
import { createMetrics } from "./metrics.js";

function setup() {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger("test", "info", { write: (line: string) => lines.push(JSON.parse(line)) });
  const metrics = createMetrics("test");
  const app = express();
  app.use(observability({ logger, metrics }));
  app.get("/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/metrics", metricsHandler(metrics));
  const channels = express.Router();
  channels.get("/:id", (req, res) => {
    req.log.info({ channelId: req.params.id, email: "alice@example.com" }, "channel read");
    res.json({ id: req.params.id });
  });
  app.use("/channels", channels);
  app.get("/boom", () => {
    throw new Error("boom");
  });
  // Lets the test wait for the response log line, written on "finish".
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  return { app, lines, metrics, flush };
}

describe("correlation id", () => {
  it("generates one and sends it back", async () => {
    const response = await request(setup().app).get("/channels/42");
    expect(response.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("reuses a valid id received from the gateway", async () => {
    const response = await request(setup().app).get("/channels/42").set("X-Request-Id", "abc-123");
    expect(response.headers["x-request-id"]).toBe("abc-123");
  });

  it("replaces an id that could corrupt the logs", async () => {
    const response = await request(setup().app).get("/channels/42").set("X-Request-Id", 'x"\\n{"level":"fatal"}');
    expect(response.headers["x-request-id"]).not.toContain('"');
  });

  it("is on every line logged during the request", async () => {
    const { app, lines, flush } = setup();
    await request(app).get("/channels/42").set("X-Request-Id", "abc-123");
    await flush();
    expect(lines.map((line) => line.requestId)).toEqual(["abc-123", "abc-123"]);
  });
});

describe("request logs", () => {
  it("log level follows the status code", async () => {
    const { app, lines, flush } = setup();
    await request(app).get("/channels/42");
    await request(app).get("/missing");
    await request(app).get("/boom");
    await flush();
    const completed = lines.filter((line) => line.msg !== "channel read");
    expect(completed.map((line) => line.level)).toEqual(["info", "warn", "error"]);
  });

  it("contain no secret, no personal data and no query string", async () => {
    const { app, lines, flush } = setup();
    await request(app)
      .get("/channels/42?code=secret-oauth-code")
      .set("Authorization", "Bearer secret-token")
      .set("Cookie", "oauth=secret-cookie")
      .set("User-Agent", "secret-agent");
    await flush();
    const logged = JSON.stringify(lines);
    for (const secret of ["secret-oauth-code", "secret-token", "secret-cookie", "secret-agent", "alice@example.com"]) {
      expect(logged).not.toContain(secret);
    }
    expect(lines.at(-1)).toMatchObject({ service: "test", req: { method: "GET", path: "/channels/42" } });
  });

  it("do not log health probes", async () => {
    const { app, lines, flush } = setup();
    await request(app).get("/health");
    await flush();
    expect(lines).toEqual([]);
  });
});

describe("serializeError", () => {
  it("drops driver fields that can hold user data", () => {
    const error = Object.assign(new Error("duplicate key value"), {
      code: "23505",
      detail: "Key (email)=(alice@example.com) already exists.",
    });
    expect(serializeError(error)).toEqual({
      type: "Error",
      message: "duplicate key value",
      code: "23505",
      stack: error.stack,
    });
  });
});

describe("request counter", () => {
  it("counts by route pattern, never by real URL", async () => {
    const { app, metrics } = setup();
    await request(app).get("/channels/1");
    await request(app).get("/channels/2");
    await request(app).get("/missing");

    const { values } = await metrics.httpRequests.get();
    expect(values).toEqual(
      expect.arrayContaining([
        { labels: { method: "GET", route: "/channels/:id", status_code: "200" }, value: 2 },
        { labels: { method: "GET", route: "unmatched", status_code: "404" }, value: 1 },
      ]),
    );
    expect(values).toHaveLength(2);
  });

  it("is exposed in Prometheus format, without counting probes", async () => {
    const { app } = setup();
    await request(app).get("/channels/1");
    await request(app).get("/health");
    const response = await request(app).get("/metrics");

    expect(response.status).toBe(200);
    expect(response.text).toContain(
      'http_requests_total{method="GET",route="/channels/:id",status_code="200",service="test"} 1',
    );
    expect(response.text).not.toContain('route="/health"');
  });
});
