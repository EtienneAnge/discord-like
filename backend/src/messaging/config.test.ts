import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const DATABASE_URL = "postgres://messaging:messaging@localhost:5432/messaging";

describe("loadConfig", () => {
  it("applique les valeurs par défaut", () => {
    expect(loadConfig({ DATABASE_URL })).toEqual({
      PORT: 3002,
      LOG_LEVEL: "info",
      DATABASE_URL,
    });
  });

  it("lit les valeurs fournies", () => {
    expect(loadConfig({ PORT: "4000", LOG_LEVEL: "debug", DATABASE_URL })).toEqual({
      PORT: 4000,
      LOG_LEVEL: "debug",
      DATABASE_URL,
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
});
