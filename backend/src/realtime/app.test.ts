import { pino } from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createMetrics } from "../observability/metrics.js";
import { createApp } from "./app.js";
import { createRealtimeMetrics } from "./metrics.js";

function buildApp(isRedisReady = true) {
  const metrics = createMetrics("realtime");
  createRealtimeMetrics(metrics.registry);
  return createApp({ logger: pino({ level: "silent" }), metrics, isRedisReady: () => isRedisReady });
}

describe("routes HTTP du service realtime", () => {
  it("GET /health répond 200", async () => {
    const response = await request(buildApp(false)).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  it("GET /ready répond 200 quand Redis est joignable", async () => {
    const response = await request(buildApp(true)).get("/ready");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ready" });
  });

  it("GET /ready répond 503 (problem+json) quand Redis n'est pas joignable", async () => {
    const response = await request(buildApp(false)).get("/ready");

    expect(response.status).toBe(503);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    expect(response.body.detail).toBe("Redis not reachable");
  });

  it("GET /metrics expose les métriques du temps réel", async () => {
    const response = await request(buildApp()).get("/metrics");

    expect(response.status).toBe(200);
    expect(response.text).toContain("realtime_connections");
    expect(response.text).toContain("realtime_subscribed_channels");
    expect(response.text).toContain("realtime_events_delivered_total");
  });

  it("une route inconnue répond 404", async () => {
    const response = await request(buildApp()).get("/channels");

    expect(response.status).toBe(404);
  });
});
