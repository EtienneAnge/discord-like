import { generateKeyPairSync } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../auth/config.js";
import { createTokenIssuer } from "../auth/token.js";
import { createVerifyJwt } from "./verifyJwt.js";

const config = loadConfig({
  DATABASE_URL: "postgres://auth:auth@localhost:5432/auth",
  PRIVATE_KEY_PATH: "unused",
});

function issuer(overrides: Partial<typeof config> = {}) {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return { pem, tokens: createTokenIssuer({ ...config, ...overrides }, pem) };
}

const trusted = issuer();
let server: Server;
let app: express.Express;

function protect(jwksUrl: string) {
  const protectedApp = express();
  const verify = createVerifyJwt({ jwksUrl, issuer: config.JWT_ISSUER, audience: config.JWT_AUDIENCE });
  protectedApp.get("/me", verify, (_req, res) => {
    res.json({ userId: res.locals.userId });
  });
  return protectedApp;
}

beforeAll(async () => {
  const keys = express().get("/jwks", (_req, res) => {
    res.json(trusted.tokens.jwks);
  });
  server = keys.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  app = protect(`http://127.0.0.1:${(server.address() as AddressInfo).port}/jwks`);
});

afterAll(() => {
  server.close();
});

const call = (token: string) => request(app).get("/me").set("Authorization", `Bearer ${token}`);

describe("verifyJwt", () => {
  it("accepte un jeton du service d'auth et expose l'utilisateur", async () => {
    const response = await call(trusted.tokens.issue("user-1"));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ userId: "user-1" });
  });

  it("refuse une requête sans jeton", async () => {
    const response = await request(app).get("/me").set("x-user-id", "user-1");

    expect(response.status).toBe(401);
    expect(response.headers["www-authenticate"]).toBe("Bearer");
  });

  it("refuse un jeton expiré, mal signé ou destiné à une autre API", async () => {
    const expired = createTokenIssuer({ ...config, TOKEN_TTL_SECONDS: -60 }, trusted.pem);
    const otherAudience = createTokenIssuer({ ...config, JWT_AUDIENCE: "other" }, trusted.pem);

    for (const token of [expired.issue("u"), otherAudience.issue("u"), issuer().tokens.issue("u"), "abc"]) {
      expect((await call(token)).status).toBe(401);
    }
  });

  it("répond 503 si les clés sont inaccessibles", async () => {
    const response = await request(protect("http://127.0.0.1:1/jwks"))
      .get("/me")
      .set("Authorization", `Bearer ${trusted.tokens.issue("u")}`);

    expect(response.status).toBe(503);
  });
});
