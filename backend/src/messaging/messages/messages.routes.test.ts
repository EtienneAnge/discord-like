import { randomUUID } from "node:crypto";
import { pino } from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { HttpError } from "../errors.js";
import { createTestAuth } from "../testing/auth.js";
import { createEventRecorder, createFakeMembership, createInMemoryMessageRepository } from "../testing/fakes.js";
import { createMessageService } from "./messages.service.js";

const auth = createTestAuth();
const userId = randomUUID();
const token = auth.tokenFor(userId);
// L'utilisateur est membre de ce channel, et d'aucun autre.
const channelId = randomUUID();
const messagesUrl = `/channels/${channelId}/messages`;

// Toute l'application HTTP (vrai verifyJwt, vraies routes, vrai service),
// avec la base et le service community remplacés par des versions en mémoire.
function setup(membership = createFakeMembership({ memberOf: [channelId] })) {
  const repository = createInMemoryMessageRepository();
  const events = createEventRecorder();
  const app = createApp({
    logger: pino({ level: "silent" }),
    checkDatabase: async () => {},
    verifyJwt: auth.verifyJwt,
    messages: createMessageService({ repository, membership, events }),
  });
  return { app, repository, membership, events };
}

describe("POST /channels/:channelId/messages", () => {
  it("répond 201 avec le message enregistré, écrit par l'utilisateur du token", async () => {
    const { app, repository } = setup();

    const response = await request(app)
      .post(messagesUrl)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Bonjour tout le monde" });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(String),
      channelId,
      authorId: userId,
      content: "Bonjour tout le monde",
      createdAt: expect.any(String),
      editedAt: null,
    });
    // Les dates sont envoyées au format ISO 8601, lisible par le frontend avec new Date(...).
    expect(new Date(response.body.createdAt).toISOString()).toBe(response.body.createdAt);
    expect(repository.all()).toHaveLength(1);
  });

  it("publie l'événement message.created", async () => {
    const { app, events } = setup();

    const response = await request(app)
      .post(messagesUrl)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Bonjour" });

    expect(events.published).toEqual([
      { type: "message.created", message: expect.objectContaining({ id: response.body.id }) },
    ]);
  });

  it("retire les espaces au début et à la fin du contenu", async () => {
    const response = await request(setup().app)
      .post(messagesUrl)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "  \n Bonjour \t " });

    expect(response.body.content).toBe("Bonjour");
  });

  it("ignore un auteur ou un identifiant envoyés dans le corps de la requête", async () => {
    // Sécurité : sinon n'importe qui pourrait écrire un message au nom d'un autre.
    const forged = { authorId: randomUUID(), id: randomUUID() };

    const response = await request(setup().app)
      .post(messagesUrl)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Bonjour", ...forged });

    expect(response.status).toBe(201);
    expect(response.body.authorId).toBe(userId);
    expect(response.body.id).not.toBe(forged.id);
  });

  it("transmet le token de l'utilisateur à community pour vérifier qu'il est membre", async () => {
    const { app, membership } = setup();

    await request(app).post(messagesUrl).set("Authorization", `Bearer ${token}`).send({ content: "Bonjour" });

    expect(membership.calls).toEqual([{ channelId, accessToken: token }]);
  });

  it("accepte un contenu de 4000 caractères exactement", async () => {
    const response = await request(setup().app)
      .post(messagesUrl)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "a".repeat(4000) });

    expect(response.status).toBe(201);
  });

  it.each([
    ["aucun corps", undefined],
    ["pas de champ content", {}],
    ["un contenu vide", { content: "" }],
    ["un contenu fait uniquement d'espaces", { content: " \n\t " }],
    ["un contenu qui n'est pas du texte", { content: 42 }],
    ["un contenu de plus de 4000 caractères", { content: "a".repeat(4001) }],
    ["un caractère nul, refusé par PostgreSQL", { content: "a\u0000b" }],
  ])("répond 400 pour %s, sans appeler community ni rien enregistrer", async (_case, body) => {
    const { app, repository, membership } = setup();

    const response = await request(app).post(messagesUrl).set("Authorization", `Bearer ${token}`).send(body);

    expect(response.status).toBe(400);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    expect(membership.calls).toEqual([]);
    expect(repository.all()).toEqual([]);
  });

  it("répond 404 si l'identifiant du channel n'est pas un UUID, sans appeler community", async () => {
    const { app, membership } = setup();

    const response = await request(app)
      .post("/channels/pas-un-uuid/messages")
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Bonjour" });

    expect(response.status).toBe(404);
    expect(response.body.detail).toBe("Channel not found");
    expect(membership.calls).toEqual([]);
  });

  it("répond 404 si l'utilisateur n'est pas membre du channel, sans rien enregistrer ni publier", async () => {
    const { app, repository, events } = setup();

    const response = await request(app)
      .post(`/channels/${randomUUID()}/messages`)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Bonjour" });

    expect(response.status).toBe(404);
    expect(response.body.detail).toBe("Channel not found");
    expect(repository.all()).toEqual([]);
    expect(events.published).toEqual([]);
  });

  it("répond 503 si le service community est injoignable", async () => {
    const { app, repository } = setup(
      createFakeMembership({ error: new HttpError(503, "Community service unavailable") }),
    );

    const response = await request(app)
      .post(messagesUrl)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Bonjour" });

    expect(response.status).toBe(503);
    expect(response.body.detail).toBe("Community service unavailable");
    expect(repository.all()).toEqual([]);
  });

  it("répond 401 avec WWW-Authenticate si community refuse le token", async () => {
    const { app } = setup(createFakeMembership({ error: new HttpError(401, "Invalid or expired token") }));

    const response = await request(app)
      .post(messagesUrl)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Bonjour" });

    expect(response.status).toBe(401);
    expect(response.headers["www-authenticate"]).toBe("Bearer");
  });
});
