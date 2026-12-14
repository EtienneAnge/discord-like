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

// Contenus refusés, à l'envoi comme à la modification (mêmes règles).
const invalidBodies = [
  ["aucun corps", undefined],
  ["pas de champ content", {}],
  ["un contenu vide", { content: "" }],
  ["un contenu fait uniquement d'espaces", { content: " \n\t " }],
  ["un contenu qui n'est pas du texte", { content: 42 }],
  ["un contenu de plus de 4000 caractères", { content: "a".repeat(4001) }],
  ["un caractère nul, refusé par PostgreSQL", { content: "a\u0000b" }],
] as const;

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

  it.each(invalidBodies)("répond 400 pour %s, sans appeler community ni rien enregistrer", async (_case, body) => {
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

describe("PATCH /channels/:channelId/messages/:messageId", () => {
  // Un message de l'utilisateur du token, déjà présent dans `channelId`.
  async function setupWithMessage(membership = createFakeMembership({ memberOf: [channelId] })) {
    const context = setup(membership);
    const original = await context.repository.create({ channelId, authorId: userId, content: "Avant" });
    return { ...context, original, url: `${messagesUrl}/${original.id}` };
  }

  it("répond 200 avec le message modifié ; seuls le contenu et editedAt changent", async () => {
    const { app, url, original } = await setupWithMessage();

    const response = await request(app).patch(url).set("Authorization", `Bearer ${token}`).send({ content: " Après " });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: original.id,
      channelId,
      authorId: userId,
      content: "Après",
      createdAt: original.createdAt.toISOString(),
      editedAt: expect.any(String),
    });
    expect(new Date(response.body.editedAt).toISOString()).toBe(response.body.editedAt);
  });

  it("publie l'événement message.updated", async () => {
    const { app, url, events, original } = await setupWithMessage();

    await request(app).patch(url).set("Authorization", `Bearer ${token}`).send({ content: "Après" });

    expect(events.published).toEqual([
      { type: "message.updated", message: expect.objectContaining({ id: original.id, content: "Après" }) },
    ]);
  });

  it("ignore un auteur envoyé dans le corps de la requête", async () => {
    const { app, url } = await setupWithMessage();

    const response = await request(app)
      .patch(url)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Après", authorId: randomUUID() });

    expect(response.body.authorId).toBe(userId);
  });

  it("répond 403 problem+json à un membre du channel qui n'est pas l'auteur", async () => {
    const { app, url, repository, original } = await setupWithMessage();

    const response = await request(app)
      .patch(url)
      .set("Authorization", `Bearer ${auth.tokenFor(randomUUID())}`)
      .send({ content: "Piraté" });

    expect(response.status).toBe(403);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    expect(response.body.detail).toBe("Only the author can edit this message");
    expect(repository.all()).toEqual([original]);
  });

  it.each(invalidBodies)("répond 400 pour %s, sans rien modifier", async (_case, body) => {
    const { app, url, repository, original } = await setupWithMessage();

    const response = await request(app).patch(url).set("Authorization", `Bearer ${token}`).send(body);

    expect(response.status).toBe(400);
    expect(repository.all()).toEqual([original]);
  });

  it("répond 404 Message not found si l'identifiant du message n'est pas un UUID", async () => {
    const { app, membership } = await setupWithMessage();

    const response = await request(app)
      .patch(`${messagesUrl}/pas-un-uuid`)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Après" });

    expect(response.status).toBe(404);
    expect(response.body.detail).toBe("Message not found");
    expect(membership.calls).toEqual([]);
  });

  it("répond 404 Message not found pour un message inexistant", async () => {
    const { app } = await setupWithMessage();

    const response = await request(app)
      .patch(`${messagesUrl}/${randomUUID()}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Après" });

    expect(response.status).toBe(404);
    expect(response.body.detail).toBe("Message not found");
  });

  it("répond 404 Channel not found si l'utilisateur n'est plus membre du channel", async () => {
    const { app, url, repository, original } = await setupWithMessage(createFakeMembership({ memberOf: [] }));

    const response = await request(app).patch(url).set("Authorization", `Bearer ${token}`).send({ content: "Après" });

    expect(response.status).toBe(404);
    expect(response.body.detail).toBe("Channel not found");
    expect(repository.all()).toEqual([original]);
  });

  it("refuse une requête sans token", async () => {
    const { app, url } = await setupWithMessage();

    const response = await request(app).patch(url).send({ content: "Après" });

    expect(response.status).toBe(401);
  });
});

describe("DELETE /channels/:channelId/messages/:messageId", () => {
  // Un message de l'utilisateur du token, déjà présent dans `channelId`.
  async function setupWithMessage(membership = createFakeMembership({ memberOf: [channelId] })) {
    const context = setup(membership);
    const original = await context.repository.create({ channelId, authorId: userId, content: "À supprimer" });
    return { ...context, original, url: `${messagesUrl}/${original.id}` };
  }

  it("répond 204 sans corps, et le message disparaît", async () => {
    const { app, url, repository } = await setupWithMessage();

    const response = await request(app).delete(url).set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(204);
    expect(response.text).toBe("");
    expect(repository.all()).toEqual([]);
  });

  it("publie l'événement message.deleted", async () => {
    const { app, url, events, original } = await setupWithMessage();

    await request(app).delete(url).set("Authorization", `Bearer ${token}`);

    expect(events.published).toEqual([{ type: "message.deleted", message: { id: original.id, channelId } }]);
  });

  it("répond 404 si on supprime deux fois, ou si on modifie un message supprimé", async () => {
    const { app, url } = await setupWithMessage();
    await request(app).delete(url).set("Authorization", `Bearer ${token}`);

    const deletedAgain = await request(app).delete(url).set("Authorization", `Bearer ${token}`);
    const edited = await request(app).patch(url).set("Authorization", `Bearer ${token}`).send({ content: "Revenu" });

    expect(deletedAgain.status).toBe(404);
    expect(edited.status).toBe(404);
  });

  it("répond 403 problem+json à un membre du channel qui n'est pas l'auteur", async () => {
    const { app, url, repository, original } = await setupWithMessage();

    const response = await request(app).delete(url).set("Authorization", `Bearer ${auth.tokenFor(randomUUID())}`);

    expect(response.status).toBe(403);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    expect(response.body.detail).toBe("Only the author can delete this message");
    expect(repository.all()).toEqual([original]);
  });

  it("répond 404 Message not found si l'identifiant du message n'est pas un UUID, sans appeler community", async () => {
    const { app, membership } = await setupWithMessage();

    const response = await request(app).delete(`${messagesUrl}/pas-un-uuid`).set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(404);
    expect(response.body.detail).toBe("Message not found");
    expect(membership.calls).toEqual([]);
  });

  it("répond 404 Channel not found si l'utilisateur n'est plus membre du channel", async () => {
    const { app, url, repository, original } = await setupWithMessage(createFakeMembership({ memberOf: [] }));

    const response = await request(app).delete(url).set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(404);
    expect(response.body.detail).toBe("Channel not found");
    expect(repository.all()).toEqual([original]);
  });

  it("refuse une requête sans token", async () => {
    const { app, url, repository, original } = await setupWithMessage();

    const response = await request(app).delete(url);

    expect(response.status).toBe(401);
    expect(repository.all()).toEqual([original]);
  });
});

describe("GET /channels/:channelId/messages", () => {
  // `count` messages déjà envoyés dans `channelId`, renvoyés dans l'ordre d'envoi.
  async function setupWithMessages(count: number, membership = createFakeMembership({ memberOf: [channelId] })) {
    const context = setup(membership);
    const sent = [];
    for (let i = 1; i <= count; i++) {
      sent.push(await context.repository.create({ channelId, authorId: userId, content: `Message ${i}` }));
    }
    return { ...context, sent };
  }

  const get = (app: ReturnType<typeof createApp>, query = "") =>
    request(app).get(`${messagesUrl}${query}`).set("Authorization", `Bearer ${token}`);

  it("renvoie par défaut les 50 messages les plus récents et le curseur de la suite", async () => {
    const { app, sent } = await setupWithMessages(51);

    const response = await get(app);

    expect(response.status).toBe(200);
    expect(response.body.messages).toHaveLength(50);
    expect(response.body.messages[0].id).toBe(sent[50]!.id);
    expect(response.body.nextCursor).toBe(sent[1]!.id);
  });

  it("renvoie les messages au même format qu'à l'envoi, dates en ISO 8601", async () => {
    const { app, sent } = await setupWithMessages(1);

    const response = await get(app);

    expect(response.body).toEqual({
      messages: [{ ...sent[0], createdAt: sent[0]!.createdAt.toISOString() }],
      nextCursor: null,
    });
  });

  it("parcourt tout l'historique page par page, du plus récent au plus ancien", async () => {
    const { app, sent } = await setupWithMessages(5);
    const seen: string[] = [];

    let response = await get(app, "?limit=2");
    seen.push(...response.body.messages.map((m: { id: string }) => m.id));
    while (response.body.nextCursor !== null) {
      response = await get(app, `?limit=2&before=${response.body.nextCursor}`);
      seen.push(...response.body.messages.map((m: { id: string }) => m.id));
    }

    expect(seen).toEqual(sent.toReversed().map((m) => m.id));
  });

  it("renvoie une page vide pour un channel sans message", async () => {
    const { app } = await setupWithMessages(0);

    const response = await get(app);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ messages: [], nextCursor: null });
  });

  it("ne renvoie pas les messages supprimés", async () => {
    const { app, sent } = await setupWithMessages(2);
    await request(app).delete(`${messagesUrl}/${sent[1]!.id}`).set("Authorization", `Bearer ${token}`);

    const response = await get(app);

    expect(response.body.messages.map((m: { id: string }) => m.id)).toEqual([sent[0]!.id]);
  });

  it.each([
    ["limit=0", "?limit=0"],
    ["limit=101", "?limit=101"],
    ["limit=abc", "?limit=abc"],
    ["limit=1.5", "?limit=1.5"],
    ["limit vide", "?limit="],
    ["before qui n'est pas un UUID", "?before=pas-un-uuid"],
  ])("répond 400 problem+json pour %s, sans appeler community", async (_case, query) => {
    const { app, membership } = await setupWithMessages(1);

    const response = await get(app, query);

    expect(response.status).toBe(400);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    expect(membership.calls).toEqual([]);
  });

  it("accepte limit=100", async () => {
    const { app } = await setupWithMessages(1);

    expect((await get(app, "?limit=100")).status).toBe(200);
  });

  it("répond 404 Channel not found si l'utilisateur n'est pas membre du channel", async () => {
    const { app } = await setupWithMessages(1, createFakeMembership({ memberOf: [] }));

    const response = await get(app);

    expect(response.status).toBe(404);
    expect(response.body.detail).toBe("Channel not found");
  });

  it("répond 404 si l'identifiant du channel n'est pas un UUID, sans appeler community", async () => {
    const { app, membership } = await setupWithMessages(0);

    const response = await request(app).get("/channels/pas-un-uuid/messages").set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(404);
    expect(membership.calls).toEqual([]);
  });

  it("répond 503 si le service community est injoignable", async () => {
    const { app } = await setupWithMessages(
      1,
      createFakeMembership({ error: new HttpError(503, "Community service unavailable") }),
    );

    expect((await get(app)).status).toBe(503);
  });

  it("refuse une requête sans token", async () => {
    const { app } = await setupWithMessages(1);

    expect((await request(app).get(messagesUrl)).status).toBe(401);
  });
});
