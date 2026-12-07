import { generateKeyPairSync, createPublicKey } from "node:crypto";
import jwt from "jsonwebtoken";
import { pino } from "pino";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createTokenIssuer } from "./token.js";
import { EmailAlreadyUsedError, type GoogleProfile, type NewUser } from "./users.js";

const config = loadConfig({
  DATABASE_URL: "postgres://auth:auth@localhost:5432/auth",
  PRIVATE_KEY_PATH: "unused",
  GOOGLE_CLIENT_ID: "client",
  GOOGLE_CLIENT_SECRET: "secret",
  REDIRECT_URI: "http://localhost:3003/auth/google/callback",
});
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const tokens = createTokenIssuer(config, privateKey.export({ type: "pkcs8", format: "pem" }).toString());

function setup() {
  const created: GoogleProfile[] = [];
  const registered: NewUser[] = [];
  const app = createApp({
    config,
    tokens,
    logger: pino({ level: "silent" }),
    checkDatabase: async () => {},
    users: {
      async create(user) {
        if (registered.some((u) => u.email === user.email)) throw new EmailAlreadyUsedError();
        registered.push(user);
        return { id: "user-2", username: user.username, email: user.email };
      },
      async findOrCreate(profile) {
        created.push(profile);
        return { id: "user-1" };
      },
    },
  });
  return { app, created, registered };
}

function fakeGoogle(emailVerified: boolean) {
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(
      url === config.GOOGLE_TOKEN_URL
        ? { access_token: "google-token" }
        : { sub: "g-123", email: "Ana@Example.org", email_verified: emailVerified, name: "Ana" },
    ),
  );
}

async function signIn(app: ReturnType<typeof setup>["app"]) {
  const login = await request(app).get("/auth/google/login");
  const state = new URL(login.headers.location!).searchParams.get("state")!;
  return request(app)
    .get("/auth/google/callback")
    .query({ state, code: "abc" })
    .set("Cookie", login.headers["set-cookie"]!);
}

afterEach(() => vi.unstubAllGlobals());

describe("inscription avec Google", () => {
  it("redirige vers Google avec state et PKCE", async () => {
    const response = await request(setup().app).get("/auth/google/login");
    const url = new URL(response.headers.location!);

    expect(response.status).toBe(302);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(String(response.headers["set-cookie"])).toContain("HttpOnly");
  });

  it("crée le compte et émet un JWT vérifiable avec le JWKS", async () => {
    fakeGoogle(true);
    const { app, created } = setup();
    const response = await signIn(app);
    const jwks = await request(app).get("/auth/.well-known/jwks.json");
    const claims = jwt.verify(response.body.token, createPublicKey({ key: jwks.body.keys[0], format: "jwk" }), {
      algorithms: ["RS256"],
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
    });

    expect(response.status).toBe(200);
    expect(claims.sub).toBe("user-1");
    expect(created).toEqual([{ sub: "g-123", email: "ana@example.org", username: "Ana", avatarUrl: null }]);
  });

  it("refuse un state qui ne correspond pas au cookie", async () => {
    const { app, created } = setup();
    const response = await request(app).get("/auth/google/callback?state=forged&code=abc");

    expect(response.status).toBe(400);
    expect(response.type).toBe("application/problem+json");
    expect(created).toEqual([]);
  });

  it("refuse un e-mail non vérifié", async () => {
    fakeGoogle(false);
    const { app, created } = setup();

    expect((await signIn(app)).status).toBe(403);
    expect(created).toEqual([]);
  });
});

describe("inscription par e-mail", () => {
  const ana = { username: "ana", email: "Ana@Example.org", password: "correct horse" };

  it("crée le compte sans renvoyer ni stocker le mot de passe en clair", async () => {
    const { app, registered } = setup();
    const response = await request(app).post("/auth/register").send(ana);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ id: "user-2", username: "ana", email: "ana@example.org" });
    expect(registered[0]!.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("refuse un e-mail déjà utilisé", async () => {
    const { app } = setup();
    await request(app).post("/auth/register").send(ana);

    expect((await request(app).post("/auth/register").send(ana)).status).toBe(409);
  });

  it("refuse des données invalides ou un JSON mal formé", async () => {
    const { app } = setup();
    const invalid = await request(app).post("/auth/register").send({ ...ana, password: "court" });
    const malformed = await request(app).post("/auth/register").type("json").send("{");

    expect(invalid.status).toBe(422);
    expect(malformed.status).toBe(400);
    expect(malformed.type).toBe("application/problem+json");
  });
});
