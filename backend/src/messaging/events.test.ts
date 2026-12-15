import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import { createLogMessageEvents, createRedisMessageEvents, type RedisPublisher } from "./events.js";

const message = {
  id: "0199a3c4-0000-7000-8000-000000000001",
  channelId: "0199a3c4-0000-7000-8000-000000000002",
  authorId: "0199a3c4-0000-7000-8000-000000000003",
  content: "Mon code de carte est 1234",
  createdAt: new Date(),
  editedAt: null,
};

describe("createLogMessageEvents", () => {
  it("écrit le type d'événement et les identifiants dans les logs, jamais le contenu", () => {
    const lines: string[] = [];
    const logger = pino({ level: "info" }, { write: (line: string) => void lines.push(line) });

    createLogMessageEvents(logger).publish({ type: "message.created", message });

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({
      event: "message.created",
      messageId: message.id,
      channelId: message.channelId,
    });
    expect(lines[0]).not.toContain(message.content);
  });

  it("écrit aussi les identifiants d'un message supprimé", () => {
    const lines: string[] = [];
    const logger = pino({ level: "info" }, { write: (line: string) => void lines.push(line) });

    createLogMessageEvents(logger).publish({
      type: "message.deleted",
      message: { id: message.id, channelId: message.channelId },
    });

    expect(JSON.parse(lines[0]!)).toMatchObject({
      event: "message.deleted",
      messageId: message.id,
      channelId: message.channelId,
    });
  });
});

describe("createRedisMessageEvents", () => {
  // Faux Redis : garde chaque publication, ou échoue avec l'erreur donnée.
  // Volontairement sans `async` : une fonction async transformerait toute erreur levée en rejet,
  // et on ne pourrait plus tester le cas d'un client qui lève une erreur directement.
  function fakeRedis(failure?: () => Promise<unknown>) {
    const published: { channel: string; payload: unknown }[] = [];
    const redis: RedisPublisher = {
      publish: (channel, json) => {
        if (failure) return failure();
        published.push({ channel, payload: JSON.parse(json) });
        return Promise.resolve(1);
      },
    };
    return { redis, published };
  }

  function logLines() {
    const lines: string[] = [];
    return { lines, logger: pino({ level: "info" }, { write: (line: string) => void lines.push(line) }) };
  }

  it("publie l'événement sur le canal Redis du channel, au format JSON de l'API REST", async () => {
    const { redis, published } = fakeRedis();

    createRedisMessageEvents(redis, pino({ level: "silent" })).publish({ type: "message.created", message });

    await vi.waitFor(() => expect(published).toHaveLength(1));
    expect(published[0]).toEqual({
      channel: `channel:${message.channelId}`,
      payload: { type: "message.created", message: { ...message, createdAt: message.createdAt.toISOString() } },
    });
  });

  it("publie un message supprimé avec ses seuls identifiants", async () => {
    const { redis, published } = fakeRedis();

    createRedisMessageEvents(redis, pino({ level: "silent" })).publish({
      type: "message.deleted",
      message: { id: message.id, channelId: message.channelId },
    });

    await vi.waitFor(() => expect(published).toHaveLength(1));
    expect(published[0]!.payload).toEqual({
      type: "message.deleted",
      message: { id: message.id, channelId: message.channelId },
    });
  });

  it("écrit toujours l'événement dans les logs, sans le contenu", async () => {
    const { redis } = fakeRedis();
    const { lines, logger } = logLines();

    createRedisMessageEvents(redis, logger).publish({ type: "message.created", message });

    expect(lines.join("\n")).toContain('"event":"message.created"');
    expect(lines.join("\n")).not.toContain(message.content);
  });

  it.each([
    ["Redis refuse la publication", () => Promise.reject(new Error("The client is offline"))],
    [
      "le client lève une erreur directement",
      () => {
        throw new Error("The client is closed");
      },
    ],
  ])("ne fait jamais échouer l'appelant quand %s : l'erreur est journalisée", async (_case, failure) => {
    const { redis } = fakeRedis(failure);
    const { lines, logger } = logLines();

    // Ne lève rien : la requête de l'utilisateur, dont le message est déjà en base, réussit.
    expect(() => createRedisMessageEvents(redis, logger).publish({ type: "message.created", message })).not.toThrow();

    await vi.waitFor(() => expect(lines.join("\n")).toContain("message event not sent to redis"));
    expect(lines.join("\n")).not.toContain(message.content);
  });
});
