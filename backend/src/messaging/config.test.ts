import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("applique les valeurs par défaut", () => {
    expect(loadConfig({})).toEqual({ PORT: 3002, LOG_LEVEL: "info" });
  });

  it("lit les valeurs fournies", () => {
    expect(loadConfig({ PORT: "4000", LOG_LEVEL: "debug" })).toEqual({
      PORT: 4000,
      LOG_LEVEL: "debug",
    });
  });

  it("refuse un port invalide", () => {
    expect(() => loadConfig({ PORT: "abc" })).toThrow(/PORT/);
  });
});
