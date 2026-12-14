import { generateKeyPairSync, randomUUID } from "node:crypto";
import { createLocalJWKSet } from "jose";
import { pino } from "pino";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { loadConfig as loadAuthConfig } from "../auth/config.js";
import { createTokenIssuer } from "../auth/token.js";
import { createVerifyJwt } from "../middlewares/verifyJwt.js";
import { createLogger } from "../observability/logger.js";
import { createApp, type AppDependencies } from "./app.js";

// On teste avec de vrais tokens, fabriqués par le code du service auth : si le format des tokens
// change un jour côté auth, ces tests le signaleront.
const authConfig = loadAuthConfig({
  DATABASE_URL: "postgres://auth:auth@localhost:5432/auth",
  PRIVATE_KEY_PATH: "unused",
});

function createIssuer() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return createTokenIssuer(authConfig, pem);
}

const trustedIssuer = createIssuer();
// Simule quelqu'un qui fabrique ses propres tokens avec sa propre clé.
const untrustedIssuer = createIssuer();

// Le vrai middleware partagé, avec les clés publiques passées directement
// au lieu d'être téléchargées depuis le service auth.
const verifyJwt = createVerifyJwt({
  keys: createLocalJWKSet(trustedIssuer.jwks),
  issuer: authConfig.JWT_ISSUER,
  audience: authConfig.JWT_AUDIENCE,
});

function buildApp(overrides: Partial<AppDependencies> = {}) {
  return createApp({
    logger: pino({ level: "silent" }),
    checkDatabase: async () => {},
    verifyJwt,
    ...overrides,
  });
}

const messagesUrl = `/channels/${randomUUID()}/messages`;

describe("GET /health", () => {
  it("répond 200 avec le statut ok, sans token", async () => {
    const response = await request(buildApp()).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });
});

describe("GET /ready", () => {
  it("répond 200 quand la base répond, sans token", async () => {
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
    expect(response.headers["content-type"]).toContain("application/problem+json");
    expect(response.body).toEqual({
      type: "about:blank",
      title: "Service Unavailable",
      status: 503,
      detail: "Database not reachable",
    });
  });
});

describe("erreurs renvoyées par l'application", () => {
  it("répond 404 problem+json pour une route inconnue", async () => {
    const response = await request(buildApp()).get("/nexiste-pas");

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toContain("application/problem+json");
  });

  it("répond 400 pour un JSON mal formé", async () => {
    const response = await request(buildApp())
      .post(messagesUrl)
      .set("Content-Type", "application/json")
      .send('{"content": "oubli de la fin');

    expect(response.status).toBe(400);
    expect(response.body.detail).toBe("Malformed JSON");
  });

  it("répond 413 pour un corps de requête trop gros", async () => {
    // Au-delà de 100 ko (limite par défaut d'express.json), la requête est refusée
    // avant même d'être lue en entier : protège la mémoire du service.
    const response = await request(buildApp())
      .post(messagesUrl)
      .send({ content: "a".repeat(200_000) });

    expect(response.status).toBe(413);
  });
});

describe("authentification des routes de messages", () => {
  it("refuse une requête sans token", async () => {
    const response = await request(buildApp()).post(messagesUrl).send({ content: "Bonjour" });

    expect(response.status).toBe(401);
    expect(response.headers["www-authenticate"]).toBe("Bearer");
    expect(response.headers["content-type"]).toContain("application/problem+json");
  });

  it("refuse un token mal formé", async () => {
    const response = await request(buildApp())
      .post(messagesUrl)
      .set("Authorization", "Bearer pas-un-jwt");

    expect(response.status).toBe(401);
  });

  it("refuse un token signé avec une autre clé que celle du service auth", async () => {
    const response = await request(buildApp())
      .post(messagesUrl)
      .set("Authorization", `Bearer ${untrustedIssuer.issue(randomUUID())}`);

    expect(response.status).toBe(401);
  });

  it("laisse passer un token valide émis par le service auth", async () => {
    const response = await request(buildApp())
      .post(messagesUrl)
      .set("Authorization", `Bearer ${trustedIssuer.issue(randomUUID())}`);

    // Les routes de messages n'existent pas encore (étape 7) : la requête a passé
    // l'authentification et arrive au 404. Ce test sera remplacé par ceux des routes.
    expect(response.status).toBe(404);
  });
});

describe("logs", () => {
  it("journalise la requête sans jamais écrire le token", async () => {
    const lines: string[] = [];
    // Le vrai logger de production (module observability commun à tous les services).
    const logger = createLogger("messaging", "info", { write: (line: string) => void lines.push(line) });
    const token = trustedIssuer.issue(randomUUID());

    await request(buildApp({ logger }))
      .post(messagesUrl)
      .set("Authorization", `Bearer ${token}`);

    // Le log de la requête est écrit quand la réponse se termine : on attend qu'il soit là,
    // sinon le test ne prouverait rien.
    await vi.waitFor(() => expect(lines.join("\n")).toContain(messagesUrl));
    expect(lines.join("\n")).not.toContain(token);
  });
});
