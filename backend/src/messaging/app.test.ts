import { pino } from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp, type AppDependencies } from "./app.js";

function buildApp(overrides: Partial<AppDependencies> = {}) {
  return createApp({
    logger: pino({ level: "silent" }),
    checkDatabase: async () => {},
    ...overrides,
  });
}

describe("GET /health", () => {
  it("répond 200 avec le statut ok", async () => {
    const response = await request(buildApp()).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });
});

describe("GET /ready", () => {
  it("répond 200 quand la base répond", async () => {
    const response = await request(buildApp()).get("/ready");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ready" });
  });

  it("répond 503 quand la base ne répond pas", async () => {
    const app = buildApp({
      checkDatabase: async () => {
        throw new Error("connection refused");
      },
    });

    const response = await request(app).get("/ready");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: "unavailable" });
  });
});
