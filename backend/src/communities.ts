import { Router, type Request, type Response } from "express";
import { randomUUID, randomBytes } from "node:crypto";
import { z } from "zod";
import { registry, userAuth, ErrorSchema } from "./openapi.js";


export interface Community {
  id: string;
  name: string;
  ownerId: string;
  inviteCode: string;
  createdAt: Date;
}

// In-memory for now, will move to PostgreSQL (functions are async for that)
const communities = new Map<string, Community>();
const members = new Map<string, Set<string>>(); // communityId -> userIds

const newInviteCode = () => randomBytes(4).toString("hex");

export const communityStore = {
  async create(name: string, ownerId: string): Promise<Community> {
    const community: Community = {
      id: randomUUID(),
      name,
      ownerId,
      inviteCode: newInviteCode(),
      createdAt: new Date(),
    };
    communities.set(community.id, community);
    members.set(community.id, new Set([ownerId]));
    return community;
  },

  async findById(id: string) {
    return communities.get(id) ?? null;
  },

  async findByInviteCode(code: string) {
    for (const c of communities.values()) if (c.inviteCode === code) return c;
    return null;
  },

  async listForUser(userId: string) {
    return [...communities.values()].filter((c) => members.get(c.id)?.has(userId));
  },

  async rename(id: string, name: string) {
    const c = communities.get(id);
    if (c) c.name = name;
    return c ?? null;
  },

  async delete(id: string) {
    communities.delete(id);
    members.delete(id);
  },

  async isMember(id: string, userId: string) {
    return members.get(id)?.has(userId) ?? false;
  },

  async listMembers(id: string) {
    return [...(members.get(id) ?? [])];
  },

  async addMember(id: string, userId: string) {
    members.get(id)?.add(userId);
  },

  async removeMember(id: string, userId: string) {
    members.get(id)?.delete(userId);
  },
};

const nameSchema = z.object({
  name: z.string().trim().min(1).max(100).openapi({ example: "My community" }),
});
const joinSchema = z.object({
  inviteCode: z.string().trim().min(1).openapi({ example: "a1b2c3d4" }),
});

// OpenAPI docs

const CommunitySchema = registry.register(
  "Community",
  z.object({
    id: z.string().uuid(),
    name: z.string(),
    ownerId: z.string(),
    inviteCode: z.string(),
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
    path: `/communities${path}`,
    tags: ["Communities"],
    summary,
    security: [{ [userAuth.name]: [] }],
    ...(request && { request }),
    responses: { 401: error("Not authenticated"), ...responses },
  });

doc("post", "", "Create a community", {
  201: json(CommunitySchema, "Community created"),
  400: error("Invalid name"),
}, body(nameSchema));
doc("get", "", "List my communities", { 200: json(z.array(CommunitySchema)) });
doc("post", "/join", "Join with an invite code", {
  200: json(CommunitySchema),
  400: error("Invalid body"),
  404: error("Invalid invite code"),
}, body(joinSchema));
doc("get", "/{id}", "Get a community", {
  200: json(CommunitySchema),
  404: error("Not found or not a member"),
}, { params: idParam });
doc("patch", "/{id}", "Rename (owner only)", {
  200: json(CommunitySchema),
  400: error("Invalid name"),
  403: error("Not the owner"),
  404: error("Not found or not a member"),
}, { params: idParam, ...body(nameSchema) });
doc("delete", "/{id}", "Delete (owner only)", {
  204: { description: "Deleted" },
  403: error("Not the owner"),
  404: error("Not found or not a member"),
}, { params: idParam });
doc("get", "/{id}/members", "List members", {
  200: json(z.array(z.string()), "Member ids"),
  404: error("Not found or not a member"),
}, { params: idParam });
doc("post", "/{id}/leave", "Leave (not allowed for the owner)", {
  204: { description: "Left" },
  400: error("The owner cannot leave"),
  404: error("Not found or not a member"),
}, { params: idParam });

// TODO: get the user from the JWT instead
function getUserId(req: Request): string | null {
  return req.header("x-user-id") ?? null;
}

// Sends 401/404 and returns null if the user is not a member
async function loadCommunity(req: Request, res: Response) {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  const community = await communityStore.findById(String(req.params.id));
  if (!community || !(await communityStore.isMember(community.id, userId))) {
    res.status(404).json({ error: "Community not found" });
    return null;
  }
  return { userId, community };
}

// Routes

export const communityRouter = Router();

communityRouter.post("/", async (req, res) => {
  const userId = getUserId(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const body = nameSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: body.error.issues });
  res.status(201).json(await communityStore.create(body.data.name, userId));
});

communityRouter.get("/", async (req, res) => {
  const userId = getUserId(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  res.json(await communityStore.listForUser(userId));
});

communityRouter.post("/join", async (req, res) => {
  const userId = getUserId(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const body = joinSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: body.error.issues });
  const community = await communityStore.findByInviteCode(body.data.inviteCode);
  if (!community) return res.status(404).json({ error: "Invalid invite code" });
  await communityStore.addMember(community.id, userId);
  res.json(community);
});

communityRouter.get("/:id", async (req, res) => {
  const ctx = await loadCommunity(req, res);
  if (ctx) res.json(ctx.community);
});

communityRouter.patch("/:id", async (req, res) => {
  const ctx = await loadCommunity(req, res);
  if (!ctx) return;
  if (ctx.community.ownerId !== ctx.userId) return res.status(403).json({ error: "Forbidden" });
  const body = nameSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: body.error.issues });
  res.json(await communityStore.rename(ctx.community.id, body.data.name));
});

communityRouter.delete("/:id", async (req, res) => {
  const ctx = await loadCommunity(req, res);
  if (!ctx) return;
  if (ctx.community.ownerId !== ctx.userId) return res.status(403).json({ error: "Forbidden" });
  await communityStore.delete(ctx.community.id);
  res.status(204).end();
});

communityRouter.get("/:id/members", async (req, res) => {
  const ctx = await loadCommunity(req, res);
  if (ctx) res.json(await communityStore.listMembers(ctx.community.id));
});

communityRouter.post("/:id/leave", async (req, res) => {
  const ctx = await loadCommunity(req, res);
  if (!ctx) return;
  if (ctx.community.ownerId === ctx.userId) {
    return res.status(400).json({ error: "Owner cannot leave, delete the community instead" });
  }
  await communityStore.removeMember(ctx.community.id, ctx.userId);
  res.status(204).end();
});
