import { Router, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { problem } from "../auth/problem.js";
import { isOwner, loadCommunity, parse, type CommunityStore } from "./communities.js";
import { body, doc, error, idParam, json, registry } from "./openapi.js";

export interface Channel {
  id: string;
  communityId: string;
  name: string;
  createdAt: Date;
}

const columns = `id, community_id AS "communityId", name, created_at AS "createdAt"`;

export function channelStore(db: Pool) {
  return {
    async create(communityId: string, name: string): Promise<Channel> {
      const { rows } = await db.query<Channel>(
        `INSERT INTO channels (community_id, name) VALUES ($1, $2) RETURNING ${columns}`,
        [communityId, name],
      );
      return rows[0]!;
    },

    async findById(id: string): Promise<Channel | null> {
      const { rows } = await db.query<Channel>(`SELECT ${columns} FROM channels WHERE id = $1`, [id]);
      return rows[0] ?? null;
    },

    async listForCommunity(communityId: string): Promise<Channel[]> {
      const { rows } = await db.query<Channel>(
        `SELECT ${columns} FROM channels WHERE community_id = $1 ORDER BY created_at`,
        [communityId],
      );
      return rows;
    },

    async rename(id: string, name: string): Promise<Channel | null> {
      const { rows } = await db.query<Channel>(`UPDATE channels SET name = $2 WHERE id = $1 RETURNING ${columns}`, [id, name]);
      return rows[0] ?? null;
    },

    async delete(id: string): Promise<void> {
      await db.query("DELETE FROM channels WHERE id = $1", [id]);
    },
  };
}

export type ChannelStore = ReturnType<typeof channelStore>;

const nameSchema = z.object({
  name: z.string().trim().min(1).max(100).openapi({ example: "general" }),
});

// OpenAPI docs

const ChannelSchema = registry.register(
  "Channel",
  z.object({
    id: z.uuid(),
    communityId: z.uuid(),
    name: z.string(),
    createdAt: z.iso.datetime(),
  }),
);

const tag = "Channels";
doc(tag, "get", "/communities/{id}/channels", "List the channels of a community", {
  200: json(z.array(ChannelSchema)),
  404: error("Community not found or not a member"),
}, { params: idParam });
doc(tag, "post", "/communities/{id}/channels", "Create a channel (owner only)", {
  201: json(ChannelSchema, "Channel created"),
  400: error("Invalid name"),
  403: error("Not the owner"),
  404: error("Community not found or not a member"),
}, { params: idParam, ...body(nameSchema) });
doc(tag, "get", "/channels/{id}", "Get a channel", {
  200: json(ChannelSchema),
  404: error("Not found or not a member"),
}, { params: idParam });
doc(tag, "patch", "/channels/{id}", "Rename a channel (owner only)", {
  200: json(ChannelSchema),
  400: error("Invalid name"),
  403: error("Not the owner"),
  404: error("Not found or not a member"),
}, { params: idParam, ...body(nameSchema) });
doc(tag, "delete", "/channels/{id}", "Delete a channel (owner only)", {
  204: { description: "Deleted" },
  403: error("Not the owner"),
  404: error("Not found or not a member"),
}, { params: idParam });

// Routes

export function channelRouter(communities: CommunityStore, channels: ChannelStore): Router {
  const router = Router();

  // Same as loadCommunity but starting from a channel id
  async function loadChannel(id: string, res: Response) {
    const channel = z.uuid().safeParse(id).success ? await channels.findById(id) : null;
    const community = channel && (await communities.findForMember(channel.communityId, res.locals.userId));
    if (!channel || !community) {
      problem(res, 404, "Channel not found");
      return null;
    }
    return { channel, community };
  }

  router.get("/communities/:id/channels", async (req, res) => {
    const community = await loadCommunity(communities, req.params.id, res);
    if (community) res.json(await channels.listForCommunity(community.id));
  });

  router.post("/communities/:id/channels", async (req, res) => {
    const community = await loadCommunity(communities, req.params.id, res);
    if (!community || !isOwner(community, res)) return;
    const input = parse(nameSchema, req, res);
    if (input) res.status(201).json(await channels.create(community.id, input.name));
  });

  router.get("/channels/:id", async (req, res) => {
    const ctx = await loadChannel(req.params.id, res);
    if (ctx) res.json(ctx.channel);
  });

  router.patch("/channels/:id", async (req, res) => {
    const ctx = await loadChannel(req.params.id, res);
    if (!ctx || !isOwner(ctx.community, res)) return;
    const input = parse(nameSchema, req, res);
    if (input) res.json(await channels.rename(ctx.channel.id, input.name));
  });

  router.delete("/channels/:id", async (req, res) => {
    const ctx = await loadChannel(req.params.id, res);
    if (!ctx || !isOwner(ctx.community, res)) return;
    await channels.delete(ctx.channel.id);
    res.status(204).end();
  });

  return router;
}
