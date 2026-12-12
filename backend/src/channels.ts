import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { registry, userAuth, ErrorSchema } from "./openapi.js";
import { communityStore } from "./communities.js";

export interface Channel {
  id: string;
  communityId: string;
  name: string;
  createdAt: Date;
}

// In-memory for now
const channels = new Map<string, Channel>();

export const channelStore = {
  async create(communityId: string, name: string): Promise<Channel> {
    const channel: Channel = {
      id: randomUUID(),
      communityId,
      name,
      createdAt: new Date(),
    };
    channels.set(channel.id, channel);
    return channel;
  },

  async findById(id: string) {
    return channels.get(id) ?? null;
  },

  async listForCommunity(communityId: string) {
    return [...channels.values()].filter((c) => c.communityId === communityId);
  },

  async rename(id: string, name: string) {
    const c = channels.get(id);
    if (c) c.name = name;
    return c ?? null;
  },

  async delete(id: string) {
    channels.delete(id);
  },
};

const nameSchema = z.object({
  name: z.string().trim().min(1).max(100).openapi({ example: "general" }),
});

// OpenAPI docs

const ChannelSchema = registry.register(
  "Channel",
  z.object({
    id: z.string().uuid(),
    communityId: z.string().uuid(),
    name: z.string(),
    createdAt: z.string().datetime(),
  }),
);

const json = (schema: z.ZodType, description = "OK") => ({
  description,
  content: { "application/json": { schema } },
});
const error = (description: string) => json(ErrorSchema, description);
const idParam = z.object({ id: z.string().uuid() });
const body = (schema: z.ZodType) => ({
  body: { content: { "application/json": { schema } } },
});

const doc = (
  method: "get" | "post" | "patch" | "delete",
  path: string,
  summary: string,
  responses: Record<number, ReturnType<typeof json> | { description: string }>,
  request?: Record<string, unknown>,
) =>
  registry.registerPath({
    method,
    path,
    tags: ["Channels"],
    summary,
    security: [{ [userAuth.name]: [] }],
    ...(request && { request }),
    responses: { 401: error("Not authenticated"), ...responses },
  });

doc("get", "/communities/{id}/channels", "List the channels of a community", {
  200: json(z.array(ChannelSchema)),
  404: error("Community not found or not a member"),
}, { params: idParam });
doc("post", "/communities/{id}/channels", "Create a channel (owner only)", {
  201: json(ChannelSchema, "Channel created"),
  400: error("Invalid name"),
  403: error("Not the owner"),
  404: error("Community not found or not a member"),
}, { params: idParam, ...body(nameSchema) });
doc("get", "/channels/{id}", "Get a channel", {
  200: json(ChannelSchema),
  404: error("Not found or not a member"),
}, { params: idParam });
doc("patch", "/channels/{id}", "Rename a channel (owner only)", {
  200: json(ChannelSchema),
  400: error("Invalid name"),
  403: error("Not the owner"),
  404: error("Not found or not a member"),
}, { params: idParam, ...body(nameSchema) });
doc("delete", "/channels/{id}", "Delete a channel (owner only)", {
  204: { description: "Deleted" },
  403: error("Not the owner"),
  404: error("Not found or not a member"),
}, { params: idParam });

// TODO: get the user from the JWT instead
function getUserId(req: Request): string | null {
  return req.header("x-user-id") ?? null;
}

// Checks the user is a member of the community, sends 401/404 otherwise
async function loadCommunity(req: Request, res: Response, communityId: string) {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  const community = await communityStore.findById(communityId);
  if (!community || !(await communityStore.isMember(community.id, userId))) {
    res.status(404).json({ error: "Community not found" });
    return null;
  }
  return { userId, community };
}

// Same thing but starting from a channel id
async function loadChannel(req: Request, res: Response) {
  if (!getUserId(req)) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  const channel = await channelStore.findById(String(req.params.id));
  if (!channel) {
    res.status(404).json({ error: "Channel not found" });
    return null;
  }
  const ctx = await loadCommunity(req, res, channel.communityId);
  if (!ctx) return null;
  return { ...ctx, channel };
}

// Routes

export const channelRouter = Router();

channelRouter.get("/communities/:id/channels", async (req, res) => {
  const ctx = await loadCommunity(req, res, String(req.params.id));
  if (ctx) res.json(await channelStore.listForCommunity(ctx.community.id));
});

channelRouter.post("/communities/:id/channels", async (req, res) => {
  const ctx = await loadCommunity(req, res, String(req.params.id));
  if (!ctx) return;
  if (ctx.community.ownerId !== ctx.userId) return res.status(403).json({ error: "Forbidden" });
  const body = nameSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: body.error.issues });
  res.status(201).json(await channelStore.create(ctx.community.id, body.data.name));
});

channelRouter.get("/channels/:id", async (req, res) => {
  const ctx = await loadChannel(req, res);
  if (ctx) res.json(ctx.channel);
});

channelRouter.patch("/channels/:id", async (req, res) => {
  const ctx = await loadChannel(req, res);
  if (!ctx) return;
  if (ctx.community.ownerId !== ctx.userId) return res.status(403).json({ error: "Forbidden" });
  const body = nameSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: body.error.issues });
  res.json(await channelStore.rename(ctx.channel.id, body.data.name));
});

channelRouter.delete("/channels/:id", async (req, res) => {
  const ctx = await loadChannel(req, res);
  if (!ctx) return;
  if (ctx.community.ownerId !== ctx.userId) return res.status(403).json({ error: "Forbidden" });
  await channelStore.delete(ctx.channel.id);
  res.status(204).end();
});
