import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const DATABASE_URL = "postgres://messaging:messaging@localhost:5432/messaging";

describe("loadConfig", () => {
  it("applique les valeurs par défaut", () => {
    expect(loadConfig({ DATABASE_URL })).toEqual({
      PORT: 3002,
      LOG_LEVEL: "info",
      DATABASE_URL,
      AUTH_JWKS_URL: "http://localhost:3003/auth/.well-known/jwks.json",
      JWT_ISSUER: "auth-service",
      JWT_AUDIENCE: "discord-like-api",
      COMMUNITY_SERVICE_URL: "http://localhost:3001",
    });
  });

  it("lit les valeurs fournies", () => {
    expect(
      loadConfig({
        PORT: "4000",
        LOG_LEVEL: "debug",
        DATABASE_URL,
        AUTH_JWKS_URL: "http://auth:3003/auth/.well-known/jwks.json",
        JWT_ISSUER: "other-issuer",
        JWT_AUDIENCE: "other-audience",
        COMMUNITY_SERVICE_URL: "http://community:3001",
      }),
    ).toEqual({
      PORT: 4000,
      LOG_LEVEL: "debug",
      DATABASE_URL,
      AUTH_JWKS_URL: "http://auth:3003/auth/.well-known/jwks.json",
      JWT_ISSUER: "other-issuer",
      JWT_AUDIENCE: "other-audience",
      COMMUNITY_SERVICE_URL: "http://community:3001",
    });
  });

  it("refuse un port invalide", () => {
    expect(() => loadConfig({ PORT: "abc", DATABASE_URL })).toThrow(/PORT/);
  });

  it("exige DATABASE_URL", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it("refuse une DATABASE_URL qui n'est pas PostgreSQL", () => {
    expect(() => loadConfig({ DATABASE_URL: "mysql://localhost/messaging" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("refuse une AUTH_JWKS_URL qui n'est pas une URL", () => {
    expect(() => loadConfig({ DATABASE_URL, AUTH_JWKS_URL: "pas-une-url" })).toThrow(
      /AUTH_JWKS_URL/,
    );
  });
});
