import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { pino } from "pino";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { observability } from "../observability/http.js";
import { createMetrics } from "../observability/metrics.js";
import { HttpError } from "./errors.js";
import { createCommunityClient } from "./membership.js";

// Faux service community : chaque channel id déclenche une réponse différente.
// On vérifie ainsi comment notre client réagit à chaque cas, sans lancer le vrai service.
// (Le test d'intégration membership.integration.test.ts, lui, utilise le vrai service community.)
const MEMBER_CHANNEL = "11111111-1111-4111-8111-111111111111";
const OTHER_CHANNEL = "22222222-2222-4222-8222-222222222222";
const REJECTED_TOKEN_CHANNEL = "33333333-3333-4333-8333-333333333333";
const BROKEN_CHANNEL = "44444444-4444-4444-8444-444444444444";
const SLOW_CHANNEL = "55555555-5555-4555-8555-555555555555";

let server: Server;
let baseUrl: string;
const receivedAuthorizations: (string | undefined)[] = [];
const receivedRequestIds: (string | undefined)[] = [];

beforeAll(async () => {
  const fakeCommunity = express().get("/channels/:id", (req, res) => {
    receivedAuthorizations.push(req.headers.authorization);
    receivedRequestIds.push(req.get("x-request-id"));
    switch (req.params.id) {
      case MEMBER_CHANNEL:
        return void res.json({ id: MEMBER_CHANNEL, name: "général" });
      case REJECTED_TOKEN_CHANNEL:
        return void res.status(401).end();
      case BROKEN_CHANNEL:
        return void res.status(500).end();
      case SLOW_CHANNEL:
        return void setTimeout(() => res.json({}), 500);
      default:
        return void res.status(404).end();
    }
  });
  server = fakeCommunity.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

describe("createCommunityClient", () => {
  it("répond true quand community répond 200, en lui transmettant le token", async () => {
    const client = createCommunityClient({ baseUrl });

    expect(await client.isChannelMember(MEMBER_CHANNEL, "token-de-test")).toBe(true);
    expect(receivedAuthorizations.at(-1)).toBe("Bearer token-de-test");
  });

  it("transmet à community l'identifiant de la requête en cours", async () => {
    const client = createCommunityClient({ baseUrl });
    const app = express()
      .use(observability({ logger: pino({ level: "silent" }), metrics: createMetrics("test") }))
      // Comme dans messaging : l'identifiant doit survivre à la lecture du corps.
      .use(express.json())
      .post("/", async (_req, res) => {
        res.json(await client.isChannelMember(MEMBER_CHANNEL, "token"));
      });

    await request(app).post("/").set("X-Request-Id", "req-42").send({ content: "salut" }).expect(200);

    expect(receivedRequestIds.at(-1)).toBe("req-42");
  });

  it("répond false quand community répond 404 (pas membre ou channel inconnu)", async () => {
    const client = createCommunityClient({ baseUrl });

    expect(await client.isChannelMember(OTHER_CHANNEL, "token-de-test")).toBe(false);
  });

  it("lève une erreur 401 quand community refuse le token", async () => {
    const client = createCommunityClient({ baseUrl });

    await expect(client.isChannelMember(REJECTED_TOKEN_CHANNEL, "token")).rejects.toMatchObject({
      status: 401,
    });
  });

  it("lève une erreur 503 quand community est en panne (500)", async () => {
    const client = createCommunityClient({ baseUrl });

    const error = await client.isChannelMember(BROKEN_CHANNEL, "token").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 503, detail: "Community service unavailable" });
  });

  it("lève une erreur 503 quand community est trop lent, sans attendre indéfiniment", async () => {
    const client = createCommunityClient({ baseUrl, timeoutMs: 50 });

    const startedAt = Date.now();
    await expect(client.isChannelMember(SLOW_CHANNEL, "token")).rejects.toMatchObject({
      status: 503,
    });
    expect(Date.now() - startedAt).toBeLessThan(400);
  });

  it("lève une erreur 503 quand community est injoignable", async () => {
    // Port 9 (« discard ») : rien n'y écoute, la connexion est refusée.
    const client = createCommunityClient({ baseUrl: "http://127.0.0.1:9" });

    await expect(client.isChannelMember(MEMBER_CHANNEL, "token")).rejects.toMatchObject({
      status: 503,
    });
  });
});
