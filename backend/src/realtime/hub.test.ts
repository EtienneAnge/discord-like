import { randomUUID } from "node:crypto";
import { pino } from "pino";
import { Registry } from "prom-client";
import { describe, expect, it, vi } from "vitest";
import { createHub, type Subscriber } from "./hub.js";
import { createRealtimeMetrics } from "./metrics.js";
import { createMemoryBroker } from "./testing/fakes.js";

const channelId = randomUUID();

function setup() {
  const lines: string[] = [];
  const logger = pino({ level: "info" }, { write: (line: string) => void lines.push(line) });
  const redis = createMemoryBroker();
  const metrics = createRealtimeMetrics(new Registry());
  return { hub: createHub({ broker: redis.broker, logger, metrics }), redis, metrics, lines };
}

function recorder() {
  const received: string[] = [];
  const subscriber: Subscriber = { send: (json) => void received.push(json) };
  return { subscriber, received };
}

describe("createHub", () => {
  it("deux ajouts simultanés au même channel attendent le même abonnement Redis", async () => {
    const { hub, redis } = setup();
    const release = redis.hold();
    const first = recorder();
    const second = recorder();

    const both = Promise.all([hub.add(channelId, first.subscriber), hub.add(channelId, second.subscriber)]);
    release();
    await both;

    expect(redis.calls).toEqual([`subscribe ${channelId}`]);
    expect(hub.deliver(channelId, "{}")).toBe(2);
  });

  it("si l'abonnement Redis échoue, tous les ajouts en attente échouent et rien ne reste", async () => {
    const { hub, redis, metrics } = setup();
    redis.failWith(new Error("The client is offline"));

    await expect(hub.add(channelId, recorder().subscriber)).rejects.toThrow("offline");

    expect(hub.deliver(channelId, "{}")).toBe(0);
    expect((await metrics.subscribedChannels.get()).values[0]?.value).toBe(0);
    // Redis revenu : un nouvel ajout relance un abonnement.
    redis.failWith(undefined);
    await hub.add(channelId, recorder().subscriber);
    expect(redis.calls).toEqual([`subscribe ${channelId}`, `subscribe ${channelId}`]);
  });

  it("transmet chaque événement une fois à chaque destinataire du channel, et à eux seuls", async () => {
    const { hub, metrics } = setup();
    const inChannel = recorder();
    const elsewhere = recorder();
    await hub.add(channelId, inChannel.subscriber);
    await hub.add(randomUUID(), elsewhere.subscriber);

    expect(hub.deliver(channelId, '{"type":"message.created"}')).toBe(1);

    expect(inChannel.received).toEqual(['{"type":"message.created"}']);
    expect(elsewhere.received).toEqual([]);
    expect((await metrics.eventsDelivered.get()).values[0]?.value).toBe(1);
  });

  it("se désabonne de Redis une seule fois, quand le dernier destinataire part", async () => {
    const { hub, redis, metrics } = setup();
    const first = recorder();
    const second = recorder();
    await hub.add(channelId, first.subscriber);
    await hub.add(channelId, second.subscriber);

    hub.remove(channelId, first.subscriber);
    hub.remove(channelId, first.subscriber); // Deux fois : sans effet.
    expect(redis.subscribed.has(channelId)).toBe(true);

    hub.remove(channelId, second.subscriber);
    expect(redis.calls.filter((call) => call.startsWith("unsubscribe"))).toEqual([`unsubscribe ${channelId}`]);
    expect((await metrics.subscribedChannels.get()).values[0]?.value).toBe(0);
  });

  it("un désabonnement Redis qui échoue est journalisé, sans faire échouer l'appelant", async () => {
    const { hub, redis, lines } = setup();
    const { subscriber } = recorder();
    await hub.add(channelId, subscriber);
    redis.broker.unsubscribe = vi.fn().mockRejectedValue(new Error("The client is offline"));

    expect(() => hub.remove(channelId, subscriber)).not.toThrow();

    await vi.waitFor(() => expect(lines.join("\n")).toContain("redis unsubscribe failed"));
  });
});
