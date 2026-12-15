import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

describe("loadConfig (realtime)", () => {
  it("applique les valeurs par défaut : port 3005 et services locaux", () => {
    const config = loadConfig({ REDIS_URL: "redis://localhost:6379" });

    expect(config).toMatchObject({
      PORT: 3005,
      LOG_LEVEL: "info",
      AUTH_JWKS_URL: "http://localhost:3003/auth/.well-known/jwks.json",
      COMMUNITY_SERVICE_URL: "http://localhost:3001",
    });
  });

  it("refuse de démarrer sans REDIS_URL", () => {
    expect(() => loadConfig({})).toThrow(/REDIS_URL/);
  });

  it.each(["http://localhost:6379", "pas-une-url"])("refuse une REDIS_URL qui n'est pas une adresse Redis : %s", (url) => {
    expect(() => loadConfig({ REDIS_URL: url })).toThrow(/REDIS_URL/);
  });
});
