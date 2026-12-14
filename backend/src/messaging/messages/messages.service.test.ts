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

describe("MessageService.edit", () => {
  // Un message d'`authorId` déjà présent dans `channelId`.
  async function setupWithMessage(membership = createFakeMembership({ memberOf: [channelId] })) {
    const context = setup(membership);
    const original = await context.repository.create({ channelId, authorId, content: "Avant" });
    return { ...context, original };
  }

  it("modifie le contenu du message de son auteur et renvoie le message modifié", async () => {
    const { service, repository, original } = await setupWithMessage();

    const edited = await service.edit({ channelId, messageId: original.id, userId: authorId, content: "Après", accessToken });

    expect(edited).toMatchObject({ id: original.id, channelId, authorId, content: "Après", createdAt: original.createdAt });
    expect(edited.editedAt).toBeInstanceOf(Date);
    expect(repository.all()).toEqual([edited]);
  });

  it("publie l'événement message.updated avec le message modifié", async () => {
    const { service, events, original } = await setupWithMessage();

    const edited = await service.edit({ channelId, messageId: original.id, userId: authorId, content: "Après", accessToken });

    expect(events.published).toEqual([{ type: "message.updated", message: edited }]);
  });

  it("vérifie l'appartenance au channel avec le token de l'utilisateur", async () => {
    const { service, membership, original } = await setupWithMessage();

    await service.edit({ channelId, messageId: original.id, userId: authorId, content: "Après", accessToken });

    expect(membership.calls).toEqual([{ channelId, accessToken }]);
  });

  it("refuse avec une 403 un membre qui n'est pas l'auteur, sans rien modifier ni publier", async () => {
    const { service, repository, events, original } = await setupWithMessage();

    const editing = service.edit({ channelId, messageId: original.id, userId: randomUUID(), content: "Piraté", accessToken });

    await expect(editing).rejects.toMatchObject({ status: 403, detail: "Only the author can edit this message" });
    expect(repository.all()).toEqual([original]);
    expect(events.published).toEqual([]);
  });

  it("refuse avec une 404 Channel not found l'auteur qui n'est plus membre du channel", async () => {
    // Ex. : l'auteur a quitté la communauté depuis l'envoi du message.
    const { service, repository, original } = await setupWithMessage(createFakeMembership({ memberOf: [] }));

    const editing = service.edit({ channelId, messageId: original.id, userId: authorId, content: "Après", accessToken });

    await expect(editing).rejects.toMatchObject({ status: 404, detail: "Channel not found" });
    expect(repository.all()).toEqual([original]);
  });

  it("répond la même 404 Channel not found à un non-membre, que le message existe ou non", async () => {
    // Sinon un non-membre pourrait tester des identifiants pour savoir lesquels existent.
    const { service, original } = await setupWithMessage(createFakeMembership({ memberOf: [] }));

    for (const messageId of [original.id, randomUUID()]) {
      const editing = service.edit({ channelId, messageId, userId: randomUUID(), content: "Après", accessToken });
      await expect(editing).rejects.toMatchObject({ status: 404, detail: "Channel not found" });
    }
  });

  it("répond 404 Message not found pour un message inexistant", async () => {
    const { service } = await setupWithMessage();

    const editing = service.edit({ channelId, messageId: randomUUID(), userId: authorId, content: "Après", accessToken });

    await expect(editing).rejects.toMatchObject({ status: 404, detail: "Message not found" });
  });

  it("répond 404 Message not found pour un message supprimé", async () => {
    const { service, repository, original } = await setupWithMessage();
    await repository.softDelete(original.id);

    const editing = service.edit({ channelId, messageId: original.id, userId: authorId, content: "Après", accessToken });

    await expect(editing).rejects.toMatchObject({ status: 404, detail: "Message not found" });
  });

  it("répond 404 Message not found si le message est dans un autre channel que celui de l'URL", async () => {
    // L'utilisateur est membre des deux channels : seule l'URL est incohérente.
    const otherChannelId = randomUUID();
    const { service, repository, original } = await setupWithMessage(
      createFakeMembership({ memberOf: [channelId, otherChannelId] }),
    );

    const editing = service.edit({
      channelId: otherChannelId,
      messageId: original.id,
      userId: authorId,
      content: "Après",
      accessToken,
    });

    await expect(editing).rejects.toMatchObject({ status: 404, detail: "Message not found" });
    expect(repository.all()).toEqual([original]);
  });

  it("répond 404 si le message est supprimé entre la lecture et la modification", async () => {
    const { service, repository, events, original } = await setupWithMessage();
    // Simule une suppression faite par une autre requête au même moment.
    repository.updateContent = async () => null;

    const editing = service.edit({ channelId, messageId: original.id, userId: authorId, content: "Après", accessToken });

    await expect(editing).rejects.toMatchObject({ status: 404, detail: "Message not found" });
    expect(events.published).toEqual([]);
  });

  it("laisse remonter une panne du service community, sans rien modifier", async () => {
    const outage = new HttpError(503, "Community service unavailable");
    const { service, repository, original } = await setupWithMessage(createFakeMembership({ error: outage }));

    const editing = service.edit({ channelId, messageId: original.id, userId: authorId, content: "Après", accessToken });

    await expect(editing).rejects.toBe(outage);
    expect(repository.all()).toEqual([original]);
  });
});

describe("MessageService.delete", () => {
  // Un message d'`authorId` déjà présent dans `channelId`.
  async function setupWithMessage(membership = createFakeMembership({ memberOf: [channelId] })) {
    const context = setup(membership);
    const original = await context.repository.create({ channelId, authorId, content: "À supprimer" });
    return { ...context, original };
  }

  it("supprime le message de son auteur : il n'est plus jamais trouvé", async () => {
    const { service, repository, original } = await setupWithMessage();

    await service.delete({ channelId, messageId: original.id, userId: authorId, accessToken });

    expect(await repository.findById(original.id)).toBeNull();
    expect(repository.all()).toEqual([]);
  });

  it("publie l'événement message.deleted avec les identifiants seulement, sans le contenu", async () => {
    const { service, events, original } = await setupWithMessage();

    await service.delete({ channelId, messageId: original.id, userId: authorId, accessToken });

    expect(events.published).toEqual([{ type: "message.deleted", message: { id: original.id, channelId } }]);
  });

  it("vérifie l'appartenance au channel avec le token de l'utilisateur", async () => {
    const { service, membership, original } = await setupWithMessage();

    await service.delete({ channelId, messageId: original.id, userId: authorId, accessToken });

    expect(membership.calls).toEqual([{ channelId, accessToken }]);
  });

  it("refuse avec une 403 un membre qui n'est pas l'auteur, sans rien supprimer ni publier", async () => {
    const { service, repository, events, original } = await setupWithMessage();

    const deleting = service.delete({ channelId, messageId: original.id, userId: randomUUID(), accessToken });

    await expect(deleting).rejects.toMatchObject({ status: 403, detail: "Only the author can delete this message" });
    expect(repository.all()).toEqual([original]);
    expect(events.published).toEqual([]);
  });

  it("répond la même 404 Channel not found à un non-membre, que le message existe ou non", async () => {
    const { service, repository, original } = await setupWithMessage(createFakeMembership({ memberOf: [] }));

    for (const messageId of [original.id, randomUUID()]) {
      const deleting = service.delete({ channelId, messageId, userId: authorId, accessToken });
      await expect(deleting).rejects.toMatchObject({ status: 404, detail: "Channel not found" });
    }
    expect(repository.all()).toEqual([original]);
  });

  it("répond 404 Message not found pour un message inexistant", async () => {
    const { service } = await setupWithMessage();

    const deleting = service.delete({ channelId, messageId: randomUUID(), userId: authorId, accessToken });

    await expect(deleting).rejects.toMatchObject({ status: 404, detail: "Message not found" });
  });

  it("répond 404 Message not found à la deuxième suppression du même message", async () => {
    const { service, events, original } = await setupWithMessage();
    await service.delete({ channelId, messageId: original.id, userId: authorId, accessToken });

    const deletingAgain = service.delete({ channelId, messageId: original.id, userId: authorId, accessToken });

    await expect(deletingAgain).rejects.toMatchObject({ status: 404, detail: "Message not found" });
    expect(events.published).toHaveLength(1);
  });

  it("répond 404 Message not found si le message est dans un autre channel que celui de l'URL", async () => {
    const otherChannelId = randomUUID();
    const { service, repository, original } = await setupWithMessage(
      createFakeMembership({ memberOf: [channelId, otherChannelId] }),
    );

    const deleting = service.delete({ channelId: otherChannelId, messageId: original.id, userId: authorId, accessToken });

    await expect(deleting).rejects.toMatchObject({ status: 404, detail: "Message not found" });
    expect(repository.all()).toEqual([original]);
  });

  it("répond 404 si le message est supprimé par une autre requête au même moment", async () => {
    const { service, repository, events, original } = await setupWithMessage();
    // Simule l'autre requête qui a supprimé le message entre la lecture et la suppression.
    repository.softDelete = async () => false;

    const deleting = service.delete({ channelId, messageId: original.id, userId: authorId, accessToken });

    await expect(deleting).rejects.toMatchObject({ status: 404, detail: "Message not found" });
    expect(events.published).toEqual([]);
  });

  it("laisse remonter une panne du service community, sans rien supprimer", async () => {
    const outage = new HttpError(503, "Community service unavailable");
    const { service, repository, original } = await setupWithMessage(createFakeMembership({ error: outage }));

    const deleting = service.delete({ channelId, messageId: original.id, userId: authorId, accessToken });

    await expect(deleting).rejects.toBe(outage);
    expect(repository.all()).toEqual([original]);
  });
});

describe("MessageService.history", () => {
  // `count` messages déjà envoyés dans `channelId`, renvoyés dans l'ordre d'envoi.
  async function setupWithMessages(count: number, membership = createFakeMembership({ memberOf: [channelId] })) {
    const context = setup(membership);
    const sent = [];
    for (let i = 1; i <= count; i++) {
      sent.push(await context.repository.create({ channelId, authorId, content: `Message ${i}` }));
    }
    return { ...context, sent };
  }

  it("renvoie les messages du plus récent au plus ancien, sans curseur quand tout tient dans la page", async () => {
    const { service, sent } = await setupWithMessages(3);

    const page = await service.history({ channelId, accessToken, limit: 10 });

    expect(page).toEqual({ messages: sent.toReversed(), nextCursor: null });
  });

  it("s'arrête à `limit` messages et donne le curseur de la page suivante", async () => {
    const { service, sent } = await setupWithMessages(5);

    const page = await service.history({ channelId, accessToken, limit: 2 });

    expect(page).toEqual({ messages: [sent[4], sent[3]], nextCursor: sent[3]!.id });
  });

  it("ne donne pas de curseur quand il reste exactement `limit` messages", async () => {
    // Le message en plus demandé à la base n'existe pas : inutile d'annoncer une page vide.
    const { service, sent } = await setupWithMessages(2);

    const page = await service.history({ channelId, accessToken, limit: 2 });

    expect(page).toEqual({ messages: sent.toReversed(), nextCursor: null });
  });

  it("reprend juste avant le curseur reçu", async () => {
    const { service, sent } = await setupWithMessages(5);
    const first = await service.history({ channelId, accessToken, limit: 2 });

    const second = await service.history({ channelId, accessToken, before: first.nextCursor!, limit: 2 });

    expect(second).toEqual({ messages: [sent[2], sent[1]], nextCursor: sent[1]!.id });
  });

  it("vérifie l'appartenance au channel avec le token de l'utilisateur", async () => {
    const { service, membership } = await setupWithMessages(1);

    await service.history({ channelId, accessToken, limit: 10 });

    expect(membership.calls).toEqual([{ channelId, accessToken }]);
  });

  it("refuse un non-membre avec une 404 Channel not found", async () => {
    const { service } = await setupWithMessages(1, createFakeMembership({ memberOf: [] }));

    await expect(service.history({ channelId, accessToken, limit: 10 })).rejects.toMatchObject({
      status: 404,
      detail: "Channel not found",
    });
  });

  it("laisse remonter une panne du service community", async () => {
    const outage = new HttpError(503, "Community service unavailable");
    const { service } = await setupWithMessages(1, createFakeMembership({ error: outage }));

    await expect(service.history({ channelId, accessToken, limit: 10 })).rejects.toBe(outage);
  });
});
