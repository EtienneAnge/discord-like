import { randomUUID } from "node:crypto";
import { pino } from "pino";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestAuth } from "../messaging/testing/auth.js";
import { createApp } from "./app.js";
import type { Channel, ChannelStore } from "./channels.js";
import type { Community, CommunityStore } from "./communities.js";

// In-memory stores: these tests cover the routes and the permission rules, not the SQL.
function createStores(): { communities: CommunityStore; channels: ChannelStore } {
  const communities = new Map<string, Community>();
  const members = new Map<string, Set<string>>();
  const channels = new Map<string, Channel>();

  return {
    communities: {
      async create(name, ownerId) {
        const id = randomUUID();
        const community = { id, name, ownerId, inviteCode: id.slice(0, 8), createdAt: new Date() };
        communities.set(id, community);
        members.set(id, new Set([ownerId]));
        return community;
      },
      async findForMember(id, userId) {
        return members.get(id)?.has(userId) ? communities.get(id)! : null;
      },
      async findByInviteCode(code) {
        return [...communities.values()].find((c) => c.inviteCode === code) ?? null;
      },
      async listForUser(userId) {
        return [...communities.values()].filter((c) => members.get(c.id)!.has(userId));
      },
      async rename(id, name) {
        return Object.assign(communities.get(id)!, { name });
      },
      async delete(id) {
        communities.delete(id);
        members.delete(id);
      },
      async listMembers(id) {
        return [...members.get(id)!];
      },
      async addMember(id, userId) {
        members.get(id)!.add(userId);
      },
      async removeMember(id, userId) {
        members.get(id)!.delete(userId);
      },
    },
    channels: {
      async create(communityId, name) {
        const channel = { id: randomUUID(), communityId, name, createdAt: new Date() };
        channels.set(channel.id, channel);
        return channel;
      },
      async findById(id) {
        return channels.get(id) ?? null;
      },
      async listForCommunity(communityId) {
        return [...channels.values()].filter((c) => c.communityId === communityId);
      },
      async rename(id, name) {
        return Object.assign(channels.get(id)!, { name });
      },
      async delete(id) {
        channels.delete(id);
      },
    },
  };
}

const auth = createTestAuth();
const owner = randomUUID();
const member = randomUUID();
const stranger = randomUUID();

let app: ReturnType<typeof createApp>;
let databaseUp: boolean;
let community: Community;
let channel: Channel;

type Method = "get" | "post" | "patch" | "delete";
const call = (userId: string, method: Method, path: string, body?: object) =>
  request(app)[method](path).set("Authorization", `Bearer ${auth.tokenFor(userId)}`).send(body);

// Every test starts with a community (an owner and a member) and one channel
beforeEach(async () => {
  databaseUp = true;
  app = createApp({
    ...createStores(),
    logger: pino({ level: "silent" }),
    verifyJwt: auth.verifyJwt,
    checkDatabase: async () => {
      if (!databaseUp) throw new Error("connection refused");
    },
  });
  community = (await call(owner, "post", "/communities", { name: "Study group" }).expect(201)).body;
  await call(member, "post", "/communities/join", { inviteCode: community.inviteCode }).expect(200);
  channel = (await call(owner, "post", `/communities/${community.id}/channels`, { name: "general" }).expect(201)).body;
});

describe("service", () => {
  it("answers on /health, and on /ready only when the database is reachable", async () => {
    await request(app).get("/ready").expect(200);
    databaseUp = false;
    await request(app).get("/ready").expect(503);
    await request(app).get("/health").expect(200);
  });

  it("refuses a request without a valid token", async () => {
    await request(app).get("/communities").expect(401);
    await request(app).get(`/channels/${channel.id}`).expect(401);
    await request(app)
      .get("/communities")
      .set("Authorization", `Bearer ${auth.untrustedTokenFor(owner)}`)
      .expect(401);
  });
});

describe("communities", () => {
  it("makes the creator the owner and a member", async () => {
    expect(community).toMatchObject({ name: "Study group", ownerId: owner });
    const { body } = await call(owner, "get", `/communities/${community.id}/members`).expect(200);
    expect(body).toEqual([owner, member]);
  });

  it("lists only the communities of the user", async () => {
    expect((await call(member, "get", "/communities").expect(200)).body).toHaveLength(1);
    expect((await call(stranger, "get", "/communities").expect(200)).body).toEqual([]);
  });

  it.each(["", "   ", "x".repeat(101)])("refuses the invalid name %j", async (name) => {
    const { body, type } = await call(owner, "post", "/communities", { name }).expect(400);
    expect(type).toBe("application/problem+json");
    expect(body.status).toBe(400);
  });

  it("refuses an unknown invite code", async () => {
    await call(stranger, "post", "/communities/join", { inviteCode: "unknown" }).expect(404);
  });

  it("does not add a member twice", async () => {
    await call(member, "post", "/communities/join", { inviteCode: community.inviteCode }).expect(200);
    const { body } = await call(owner, "get", `/communities/${community.id}/members`);
    expect(body).toEqual([owner, member]);
  });

  it("lets a member leave, but not the owner", async () => {
    await call(member, "post", `/communities/${community.id}/leave`).expect(204);
    await call(member, "get", `/communities/${community.id}`).expect(404);
    await call(owner, "post", `/communities/${community.id}/leave`).expect(400);
  });

  it("lets the owner rename and delete", async () => {
    const { body } = await call(owner, "patch", `/communities/${community.id}`, { name: "New name" }).expect(200);
    expect(body.name).toBe("New name");
    await call(owner, "delete", `/communities/${community.id}`).expect(204);
    await call(owner, "get", `/communities/${community.id}`).expect(404);
  });
});

describe("channels", () => {
  it("lets a member list and read channels", async () => {
    const { body } = await call(member, "get", `/communities/${community.id}/channels`).expect(200);
    expect(body).toEqual([channel]);
    await call(member, "get", `/channels/${channel.id}`).expect(200);
  });

  it("lets the owner rename and delete", async () => {
    const { body } = await call(owner, "patch", `/channels/${channel.id}`, { name: "help" }).expect(200);
    expect(body.name).toBe("help");
    await call(owner, "delete", `/channels/${channel.id}`).expect(204);
    await call(owner, "get", `/channels/${channel.id}`).expect(404);
  });

  it("answers 404 for an id that is not a UUID", async () => {
    await call(owner, "get", "/channels/abc").expect(404);
  });
});

describe("permissions", () => {
  const ownerOnly: [Method, () => string][] = [
    ["patch", () => `/communities/${community.id}`],
    ["delete", () => `/communities/${community.id}`],
    ["post", () => `/communities/${community.id}/channels`],
    ["patch", () => `/channels/${channel.id}`],
    ["delete", () => `/channels/${channel.id}`],
  ];
  const memberOnly: [Method, () => string][] = [
    ["get", () => `/communities/${community.id}`],
    ["get", () => `/communities/${community.id}/members`],
    ["get", () => `/communities/${community.id}/channels`],
    ["post", () => `/communities/${community.id}/leave`],
    ["get", () => `/channels/${channel.id}`],
  ];

  it("answers 403 to a member on every owner-only route", async () => {
    for (const [method, path] of ownerOnly) await call(member, method, path(), { name: "x" }).expect(403);
  });

  it("answers 404 to a non-member everywhere, so that nobody learns it exists", async () => {
    for (const [method, path] of [...ownerOnly, ...memberOnly]) {
      await call(stranger, method, path(), method === "get" ? undefined : { name: "x" }).expect(404);
    }
  });
});
