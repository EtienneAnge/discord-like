import { Router, type Request, type Response } from "express";
import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { problem } from "../auth/problem.js";
import { body, doc, error, idParam, json, registry } from "./openapi.js";

export interface Community {
  id: string;
  name: string;
  ownerId: string;
  inviteCode: string;
  createdAt: Date;
}

const columns = `id, name, owner_id AS "ownerId", invite_code AS "inviteCode", created_at AS "createdAt"`;
const newInviteCode = () => randomBytes(4).toString("hex");

// Data access: the routes never write SQL themselves
export function communityStore(db: Pool) {
  return {
    async create(name: string, ownerId: string): Promise<Community> {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query<Community>(
          `INSERT INTO communities (name, owner_id, invite_code) VALUES ($1, $2, $3) RETURNING ${columns}`,
          [name, ownerId, newInviteCode()],
        );
        const community = rows[0]!;
        await client.query("INSERT INTO community_members (community_id, user_id) VALUES ($1, $2)", [community.id, ownerId]);
        await client.query("COMMIT");
        return community;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },

    // Returns the community only if the user is a member
    async findForMember(id: string, userId: string): Promise<Community | null> {
      const { rows } = await db.query<Community>(
        `SELECT ${columns} FROM communities c
         WHERE id = $1 AND EXISTS (SELECT 1 FROM community_members WHERE community_id = c.id AND user_id = $2)`,
        [id, userId],
      );
      return rows[0] ?? null;
    },

    async findByInviteCode(code: string): Promise<Community | null> {
      const { rows } = await db.query<Community>(`SELECT ${columns} FROM communities WHERE invite_code = $1`, [code]);
      return rows[0] ?? null;
    },

    async listForUser(userId: string): Promise<Community[]> {
      const { rows } = await db.query<Community>(
        `SELECT ${columns} FROM communities c JOIN community_members m ON m.community_id = c.id
         WHERE m.user_id = $1 ORDER BY c.created_at`,
        [userId],
      );
      return rows;
    },

    async rename(id: string, name: string): Promise<Community | null> {
      const { rows } = await db.query<Community>(
        `UPDATE communities SET name = $2 WHERE id = $1 RETURNING ${columns}`,
        [id, name],
      );
      return rows[0] ?? null;
    },

    // Members and channels are removed by ON DELETE CASCADE
    async delete(id: string): Promise<void> {
      await db.query("DELETE FROM communities WHERE id = $1", [id]);
    },

    async listMembers(id: string): Promise<string[]> {
      const { rows } = await db.query<{ user_id: string }>(
        "SELECT user_id FROM community_members WHERE community_id = $1 ORDER BY joined_at",
        [id],
      );
      return rows.map((row) => row.user_id);
    },

    async addMember(id: string, userId: string): Promise<void> {
      await db.query(
        "INSERT INTO community_members (community_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [id, userId],
      );
    },

    async removeMember(id: string, userId: string): Promise<void> {
      await db.query("DELETE FROM community_members WHERE community_id = $1 AND user_id = $2", [id, userId]);
    },
  };
}

export type CommunityStore = ReturnType<typeof communityStore>;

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
    id: z.uuid(),
    name: z.string(),
    ownerId: z.uuid(),
    inviteCode: z.string(),
    createdAt: z.iso.datetime(),
  }),
);

const tag = "Communities";
doc(tag, "post", "/communities", "Create a community", {
  201: json(CommunitySchema, "Community created"),
  400: error("Invalid name"),
}, body(nameSchema));
doc(tag, "get", "/communities", "List my communities", { 200: json(z.array(CommunitySchema)) });
doc(tag, "post", "/communities/join", "Join with an invite code", {
  200: json(CommunitySchema),
  400: error("Invalid body"),
  404: error("Invalid invite code"),
}, body(joinSchema));
doc(tag, "get", "/communities/{id}", "Get a community", {
  200: json(CommunitySchema),
  404: error("Not found or not a member"),
}, { params: idParam });
doc(tag, "patch", "/communities/{id}", "Rename (owner only)", {
  200: json(CommunitySchema),
  400: error("Invalid name"),
  403: error("Not the owner"),
  404: error("Not found or not a member"),
}, { params: idParam, ...body(nameSchema) });
doc(tag, "delete", "/communities/{id}", "Delete with its channels (owner only)", {
  204: { description: "Deleted" },
  403: error("Not the owner"),
  404: error("Not found or not a member"),
}, { params: idParam });
doc(tag, "get", "/communities/{id}/members", "List members", {
  200: json(z.array(z.uuid()), "Member ids"),
  404: error("Not found or not a member"),
}, { params: idParam });
doc(tag, "post", "/communities/{id}/leave", "Leave (not allowed for the owner)", {
  204: { description: "Left" },
  400: error("The owner cannot leave"),
  404: error("Not found or not a member"),
}, { params: idParam });

// Set by the verifyJwt middleware
export const currentUser = (res: Response): string => res.locals.userId;

// Sends 404 and returns null if the community does not exist or the user is not a member
export async function loadCommunity(store: CommunityStore, id: string, res: Response) {
  const community = z.uuid().safeParse(id).success ? await store.findForMember(id, currentUser(res)) : null;
  if (!community) problem(res, 404, "Community not found");
  return community;
}

export const isOwner = (community: Community, res: Response) => {
  if (community.ownerId === currentUser(res)) return true;
  problem(res, 403, "Only the owner can do this");
  return false;
};

export function parse<T>(schema: z.ZodType<T>, req: Request, res: Response): T | null {
  const result = schema.safeParse(req.body);
  if (!result.success) problem(res, 400, z.prettifyError(result.error));
  return result.success ? result.data : null;
}

// Routes

export function communityRouter(store: CommunityStore): Router {
  const router = Router();

  router.post("/", async (req, res) => {
    const input = parse(nameSchema, req, res);
    if (input) res.status(201).json(await store.create(input.name, currentUser(res)));
  });

  router.get("/", async (_req, res) => {
    res.json(await store.listForUser(currentUser(res)));
  });

  router.post("/join", async (req, res) => {
    const input = parse(joinSchema, req, res);
    if (!input) return;
    const community = await store.findByInviteCode(input.inviteCode);
    if (!community) return problem(res, 404, "Invalid invite code");
    await store.addMember(community.id, currentUser(res));
    res.json(community);
  });

  router.get("/:id", async (req, res) => {
    const community = await loadCommunity(store, req.params.id, res);
    if (community) res.json(community);
  });

  router.patch("/:id", async (req, res) => {
    const community = await loadCommunity(store, req.params.id, res);
    if (!community || !isOwner(community, res)) return;
    const input = parse(nameSchema, req, res);
    if (input) res.json(await store.rename(community.id, input.name));
  });

  router.delete("/:id", async (req, res) => {
    const community = await loadCommunity(store, req.params.id, res);
    if (!community || !isOwner(community, res)) return;
    await store.delete(community.id);
    res.status(204).end();
  });

  router.get("/:id/members", async (req, res) => {
    const community = await loadCommunity(store, req.params.id, res);
    if (community) res.json(await store.listMembers(community.id));
  });

  router.post("/:id/leave", async (req, res) => {
    const community = await loadCommunity(store, req.params.id, res);
    if (!community) return;
    if (community.ownerId === currentUser(res)) {
      return problem(res, 400, "The owner cannot leave, delete the community instead");
    }
    await store.removeMember(community.id, currentUser(res));
    res.status(204).end();
  });

  return router;
}
