import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HttpError } from "../errors.js";
import { createEventRecorder, createFakeMembership, createInMemoryMessageRepository } from "../testing/fakes.js";
import { createMessageService } from "./messages.service.js";

const channelId = randomUUID();
const authorId = randomUUID();
const accessToken = "token-de-l-utilisateur";

// Le service avec ses dépendances en mémoire : l'utilisateur est membre de `channelId` seulement.
function setup(membership = createFakeMembership({ memberOf: [channelId] })) {
  const repository = createInMemoryMessageRepository();
  const events = createEventRecorder();
  const service = createMessageService({ repository, membership, events });
  return { service, repository, membership, events };
}

describe("MessageService.send", () => {
  it("enregistre le message d'un membre du channel et le renvoie", async () => {
    const { service, repository } = setup();

    const message = await service.send({ channelId, authorId, content: "Bonjour", accessToken });

    expect(message).toMatchObject({ channelId, authorId, content: "Bonjour", editedAt: null });
    expect(repository.all()).toEqual([message]);
  });

  it("vérifie l'appartenance au channel avec le token de l'utilisateur", async () => {
    const { service, membership } = setup();

    await service.send({ channelId, authorId, content: "Bonjour", accessToken });

    expect(membership.calls).toEqual([{ channelId, accessToken }]);
  });

  it("publie l'événement message.created avec le message enregistré", async () => {
    const { service, events } = setup();

    const message = await service.send({ channelId, authorId, content: "Bonjour", accessToken });

    expect(events.published).toEqual([{ type: "message.created", message }]);
  });

  it("refuse un non-membre avec une 404, sans rien enregistrer ni publier", async () => {
    const { service, repository, events } = setup();

    const sending = service.send({ channelId: randomUUID(), authorId, content: "Bonjour", accessToken });

    await expect(sending).rejects.toThrow(HttpError);
    await expect(sending).rejects.toMatchObject({ status: 404, detail: "Channel not found" });
    expect(repository.all()).toEqual([]);
    expect(events.published).toEqual([]);
  });

  it("laisse remonter une panne du service community, sans rien enregistrer", async () => {
    const outage = new HttpError(503, "Community service unavailable");
    const { service, repository, events } = setup(createFakeMembership({ error: outage }));

    await expect(service.send({ channelId, authorId, content: "Bonjour", accessToken })).rejects.toBe(outage);
    expect(repository.all()).toEqual([]);
    expect(events.published).toEqual([]);
  });

  it("ne publie aucun événement si l'enregistrement en base échoue", async () => {
    const { service, repository, events } = setup();
    repository.create = async () => {
      throw new Error("database is down");
    };

    await expect(service.send({ channelId, authorId, content: "Bonjour", accessToken })).rejects.toThrow(
      "database is down",
    );
    expect(events.published).toEqual([]);
  });
});
