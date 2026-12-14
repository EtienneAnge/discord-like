import { randomUUID } from "node:crypto";
import { pino } from "pino";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../observability/logger.js";
import { createApp, type AppDependencies } from "./app.js";
import { createLogMessageEvents, type MessageEvents } from "./events.js";
import { createMessageService } from "./messages/messages.service.js";
import { createTestAuth } from "./testing/auth.js";
import { createEventRecorder, createFakeMembership, createInMemoryMessageRepository } from "./testing/fakes.js";

const auth = createTestAuth();
const channelId = randomUUID();

// L'utilisateur est membre de `channelId` ; base et service community remplacés par des versions en mémoire.
function messageService(events: MessageEvents = createEventRecorder()) {
  return createMessageService({
    repository: createInMemoryMessageRepository(),
    membership: createFakeMembership({ memberOf: [channelId] }),
    events,
  });
}

function buildApp(overrides: Partial<AppDependencies> = {}) {
  return createApp({
    logger: pino({ level: "silent" }),
    checkDatabase: async () => {},
    verifyJwt: auth.verifyJwt,
    messages: messageService(),
    ...overrides,
  });
}

const messagesUrl = `/channels/${channelId}/messages`;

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
      .set("Authorization", `Bearer ${auth.untrustedTokenFor(randomUUID())}`);

    expect(response.status).toBe(401);
  });

  it("laisse passer un token valide émis par le service auth", async () => {
    const response = await request(buildApp())
      .post(messagesUrl)
      .set("Authorization", `Bearer ${auth.tokenFor(randomUUID())}`)
      .send({ content: "Bonjour" });

    // Le détail des routes est testé dans messages/messages.routes.test.ts.
    expect(response.status).toBe(201);
  });
});

describe("logs", () => {
  it("journalise la requête et l'événement sans jamais écrire le token ni le contenu", async () => {
    const lines: string[] = [];
    // Le vrai logger de production (module observability commun à tous les services),
    // utilisé à la fois pour les requêtes et pour les événements, comme dans index.ts.
    const logger = createLogger("messaging", "info", { write: (line: string) => void lines.push(line) });
    const token = auth.tokenFor(randomUUID());
    const content = "Message privé à ne pas retrouver dans les logs";

    await request(buildApp({ logger, messages: messageService(createLogMessageEvents(logger)) }))
      .post(messagesUrl)
      .set("Authorization", `Bearer ${token}`)
      .send({ content });

    // Le log de la requête est écrit quand la réponse se termine : on attend qu'il soit là,
    // sinon le test ne prouverait rien.
    await vi.waitFor(() => expect(lines.join("\n")).toContain(messagesUrl));
    expect(lines.join("\n")).toContain("message.created");
    expect(lines.join("\n")).not.toContain(token);
    expect(lines.join("\n")).not.toContain(content);
  });
});
