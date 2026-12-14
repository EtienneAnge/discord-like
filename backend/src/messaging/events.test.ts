import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { createLogMessageEvents } from "./events.js";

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
