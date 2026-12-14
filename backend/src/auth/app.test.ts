import { generateKeyPairSync, createPublicKey } from "node:crypto";
import jwt from "jsonwebtoken";
import { pino } from "pino";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import type { ConsumeResult, NewRefreshToken, RefreshTokenStore } from "./refreshTokens.js";
import { createTokenIssuer } from "./token.js";
import { EmailAlreadyUsedError, type GoogleProfile, type NewUser, type OwnProfile } from "./users.js";

const config = loadConfig({
  DATABASE_URL: "postgres://auth:auth@localhost:5432/auth",
  PRIVATE_KEY_PATH: "unused",
  GOOGLE_CLIENT_ID: "client",
  GOOGLE_CLIENT_SECRET: "secret",
  REDIRECT_URI: "http://localhost:3003/auth/google/callback",
});
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const tokens = createTokenIssuer(config, privateKey.export({ type: "pkcs8", format: "pem" }).toString());

function memoryRefreshTokens(): RefreshTokenStore {
  const rows: (NewRefreshToken & { used: boolean; revoked: boolean })[] = [];
  return {
    async create(token) {
      rows.push({ ...token, used: false, revoked: false });
    },
    async consume(hash): Promise<ConsumeResult> {
      const row = rows.find((r) => r.hash === hash);
      if (!row) return null;
      if (row.used) {
        const family = rows.filter((r) => r.familyId === row.familyId && !r.revoked);
        family.forEach((r) => (r.revoked = true));
        return family.length ? "reused" : null;
      }
      if (row.revoked || row.expiresAt <= new Date()) return null;
      row.used = true;
      return { userId: row.userId, familyId: row.familyId };
    },
    async revokeFamily(hash) {
      const row = rows.find((r) => r.hash === hash);
      rows.filter((r) => r.familyId === row?.familyId).forEach((r) => (r.revoked = true));
    },
  };
}

const TOM_ID = "0190a8f0-0000-7000-8000-000000000001";

function memoryProfiles(seed: OwnProfile[]) {
  const profiles = new Map(seed.map((p) => [p.id, { ...p }]));
  return {
    async findProfile(id: string) {
      const profile = profiles.get(id);
      return profile ? { ...profile } : null;
    },
    async updateProfile(id: string, patch: { username?: string | undefined; avatarUrl?: string | null | undefined }) {
      const profile = profiles.get(id);
      if (!profile) return null;
      if (patch.username !== undefined) profile.username = patch.username;
      if (patch.avatarUrl !== undefined) profile.avatarUrl = patch.avatarUrl;
      return { ...profile };
    },
  };
}

function setup(appConfig = config) {
  const created: GoogleProfile[] = [];
  const registered: NewUser[] = [];
  const app = createApp({
    config: appConfig,
    tokens,
    refreshTokens: memoryRefreshTokens(),
    logger: pino({ level: "silent" }),
    checkDatabase: async () => {},
    users: {
      async findCredentials(email) {
        const user = registered.find((u) => u.email === email);
        return user ? { id: "user-2", passwordHash: user.passwordHash } : null;
      },
      async create(user) {
        if (registered.some((u) => u.email === user.email)) throw new EmailAlreadyUsedError();
        registered.push(user);
        return { id: "user-2", username: user.username, email: user.email };
      },
      async findOrCreate(profile) {
        created.push(profile);
        return { id: "user-1" };
      },
      ...memoryProfiles([
        { id: "user-2", username: "ana", email: "ana@example.org", avatarUrl: null },
        { id: TOM_ID, username: "tom", email: "tom@example.org", avatarUrl: "https://cdn.example.org/tom.png" },
      ]),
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
    const redirect = new URL(response.headers.location!);
    const token = new URLSearchParams(redirect.hash.slice(1)).get("token")!;
    const claims = jwt.verify(token, createPublicKey({ key: jwks.body.keys[0], format: "jwk" }), {
      algorithms: ["RS256"],
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
    });

    expect(response.status).toBe(302);
    expect(redirect.origin + redirect.pathname).toBe(`${config.FRONT_URL}/login`);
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

describe("connexion par e-mail", () => {
  const ana = { username: "ana", email: "ana@example.org", password: "correct horse" };

  async function registeredApp() {
    const { app } = setup();
    await request(app).post("/auth/register").send(ana);
    return app;
  }

  it("émet un JWT pour le bon mot de passe", async () => {
    const response = await request(await registeredApp())
      .post("/auth/login")
      .send({ email: "Ana@Example.org", password: ana.password });

    expect(response.status).toBe(200);
    expect(jwt.decode(response.body.token)).toMatchObject({ sub: "user-2", aud: config.JWT_AUDIENCE });
  });

  it("répond pareil pour un mauvais mot de passe et un e-mail inconnu", async () => {
    const app = await registeredApp();
    const wrong = await request(app).post("/auth/login").send({ email: ana.email, password: "faux" });
    const unknown = await request(app).post("/auth/login").send({ email: "tom@example.org", password: "faux" });

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });
});

describe("limitation des tentatives de connexion", () => {
  const ana = { username: "ana", email: "ana@example.org", password: "correct horse" };

  async function appWithAna() {
    const { app } = setup();
    await request(app).post("/auth/register").send(ana);
    return app;
  }

  const attempt = (app: Awaited<ReturnType<typeof appWithAna>>, email: string, password: string) =>
    request(app).post("/auth/login").send({ email, password });

  afterEach(() => vi.useRealTimers());

  it("répond 429 avec Retry-After au-delà de la limite, même avec le bon mot de passe", async () => {
    const app = await appWithAna();
    for (let i = 0; i < 5; i++) expect((await attempt(app, ana.email, "faux")).status).toBe(401);
    const blocked = await attempt(app, ana.email, ana.password);

    expect(blocked.status).toBe(429);
    expect(blocked.type).toBe("application/problem+json");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    expect(Number(blocked.headers["retry-after"])).toBeLessThanOrEqual(60);
  });

  it("compte chaque e-mail séparément, sans tenir compte de la casse", async () => {
    const app = await appWithAna();
    for (let i = 0; i < 5; i++) await attempt(app, "ANA@Example.org", "faux");

    expect((await attempt(app, ana.email, ana.password)).status).toBe(429);
    expect((await attempt(app, "tom@example.org", "faux")).status).toBe(401);
  });

  it("autorise de nouveau une fois la fenêtre écoulée", async () => {
    const app = await appWithAna();
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let i = 0; i < 5; i++) await attempt(app, ana.email, "faux");
    expect((await attempt(app, ana.email, ana.password)).status).toBe(429);

    vi.setSystemTime(Date.now() + 61_000);
    expect((await attempt(app, ana.email, ana.password)).status).toBe(200);
  });
});

describe("profil", () => {
  const ana = { username: "ana", email: "ana@example.org", password: "correct horse" };

  async function signedIn() {
    const { app } = setup();
    await request(app).post("/auth/register").send(ana);
    const login = await request(app).post("/auth/login").send({ email: ana.email, password: ana.password });
    return { app, bearer: `Bearer ${login.body.token}` };
  }

  const patch = (app: Awaited<ReturnType<typeof signedIn>>["app"], bearer: string, body: unknown) =>
    request(app).patch("/users/me").set("Authorization", bearer).type("application/merge-patch+json").send(JSON.stringify(body));

  it("exige un jeton valide", async () => {
    const { app } = await signedIn();

    expect((await request(app).get("/users/me")).status).toBe(401);
    expect((await request(app).get("/users/me").set("Authorization", "Bearer faux")).status).toBe(401);
    expect((await request(app).patch("/users/me").send({ username: "zoe" })).status).toBe(401);
    expect((await request(app).get(`/users/${TOM_ID}`)).status).toBe(401);
  });

  it("renvoie son propre profil, e-mail compris", async () => {
    const { app, bearer } = await signedIn();
    const response = await request(app).get("/users/me").set("Authorization", bearer);

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toEqual({ id: "user-2", username: "ana", email: "ana@example.org", avatarUrl: null });
  });

  it("modifie seulement les champs envoyés (JSON Merge Patch)", async () => {
    const { app, bearer } = await signedIn();
    const renamed = await patch(app, bearer, { username: "ana2" });
    const withAvatar = await patch(app, bearer, { avatarUrl: "https://cdn.example.org/ana.png" });
    const unchanged = await patch(app, bearer, {});

    expect(renamed.body).toMatchObject({ username: "ana2", avatarUrl: null });
    expect(withAvatar.body).toMatchObject({ username: "ana2", avatarUrl: "https://cdn.example.org/ana.png" });
    expect(unchanged.status).toBe(200);
    expect(unchanged.body).toMatchObject({ username: "ana2", avatarUrl: "https://cdn.example.org/ana.png" });
  });

  it("efface l'avatar avec null et accepte application/json", async () => {
    const { app, bearer } = await signedIn();
    await patch(app, bearer, { avatarUrl: "https://cdn.example.org/ana.png" });
    const cleared = await request(app).patch("/users/me").set("Authorization", bearer).send({ avatarUrl: null });

    expect(cleared.status).toBe(200);
    expect(cleared.body.avatarUrl).toBeNull();
  });

  it("refuse les données invalides", async () => {
    const { app, bearer } = await signedIn();
    const invalid = [
      { username: "ab" },
      { username: "x".repeat(33) },
      { username: null },
      { avatarUrl: "http://cdn.example.org/ana.png" },
      { avatarUrl: "pas une url" },
      { email: "autre@example.org" },
      { id: "user-9" },
    ];

    for (const body of invalid) {
      const response = await patch(app, bearer, body);
      expect(response.status, JSON.stringify(body)).toBe(422);
      expect(response.type).toBe("application/problem+json");
    }
    expect((await request(app).get("/users/me").set("Authorization", bearer)).body.username).toBe("ana");
  });

  it("refuse un JSON mal formé", async () => {
    const { app, bearer } = await signedIn();
    const response = await request(app).patch("/users/me").set("Authorization", bearer).type("json").send("{");

    expect(response.status).toBe(400);
  });

  it("montre le profil public d'un autre utilisateur sans son e-mail", async () => {
    const { app, bearer } = await signedIn();
    const response = await request(app).get(`/users/${TOM_ID}`).set("Authorization", bearer);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: TOM_ID, username: "tom", avatarUrl: "https://cdn.example.org/tom.png" });
  });

  it("répond 404 pour un utilisateur inconnu ou un identifiant invalide", async () => {
    const { app, bearer } = await signedIn();
    const unknown = await request(app).get("/users/0190a8f0-0000-7000-8000-0000000000ff").set("Authorization", bearer);
    const malformed = await request(app).get("/users/pas-un-uuid").set("Authorization", bearer);

    expect(unknown.status).toBe(404);
    expect(malformed.status).toBe(404);
    expect(malformed.type).toBe("application/problem+json");
  });
});

describe("renouvellement et déconnexion", () => {
  const ana = { username: "ana", email: "ana@example.org", password: "correct horse" };

  async function signedIn() {
    const { app } = setup();
    await request(app).post("/auth/register").send(ana);
    const login = await request(app).post("/auth/login").send({ email: ana.email, password: ana.password });
    return { app, refreshToken: login.body.refresh_token as string };
  }

  const refresh = (app: ReturnType<typeof setup>["app"], refreshToken: string) =>
    request(app).post("/auth/token").send({ grant_type: "refresh_token", refresh_token: refreshToken });

  it("renvoie un refresh token opaque à la connexion", async () => {
    const { refreshToken } = await signedIn();

    expect(refreshToken).toBeTruthy();
    expect(jwt.decode(refreshToken)).toBeNull();
  });

  it("échange un refresh token contre une nouvelle paire", async () => {
    const { app, refreshToken } = await signedIn();
    const response = await refresh(app, refreshToken);

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(jwt.decode(response.body.token)).toMatchObject({ sub: "user-2" });
    expect(response.body.refresh_token).not.toBe(refreshToken);
  });

  it("révoque toute la chaîne quand un refresh token est rejoué", async () => {
    const { app, refreshToken } = await signedIn();
    const rotated = await refresh(app, refreshToken);
    const replay = await refresh(app, refreshToken);
    const afterReplay = await refresh(app, rotated.body.refresh_token);

    expect(replay.status).toBe(401);
    expect(afterReplay.status).toBe(401);
  });

  it("refuse un refresh token inconnu ou une requête invalide", async () => {
    const { app } = await signedIn();
    const unknown = await refresh(app, "inconnu");
    const invalid = await request(app).post("/auth/token").send({ grant_type: "password", refresh_token: "x" });

    expect(unknown.status).toBe(401);
    expect(unknown.type).toBe("application/problem+json");
    expect(invalid.status).toBe(422);
  });

  it("révoque la session à la déconnexion", async () => {
    const { app, refreshToken } = await signedIn();
    const rotated = await refresh(app, refreshToken);
    const logout = await request(app).post("/auth/revoke").send({ refresh_token: rotated.body.refresh_token });

    expect(logout.status).toBe(200);
    expect((await refresh(app, rotated.body.refresh_token)).status).toBe(401);
  });

  it("répond 200 pour un token inconnu et 422 sans token", async () => {
    const { app } = await signedIn();

    expect((await request(app).post("/auth/revoke").send({ refresh_token: "inconnu" })).status).toBe(200);
    expect((await request(app).post("/auth/revoke").send({})).status).toBe(422);
  });
});

describe("sans identifiants Google", () => {
  const env = { DATABASE_URL: config.DATABASE_URL, PRIVATE_KEY_PATH: "unused" };

  it("démarre, garde l'inscription par e-mail et désactive Google", async () => {
    const app = createApp({
      config: loadConfig({ ...env, GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "" }),
      tokens,
      refreshTokens: memoryRefreshTokens(),
      logger: pino({ level: "silent" }),
      checkDatabase: async () => {},
      users: {
        create: async ({ username, email }) => ({ id: "user-3", username, email }),
        findCredentials: async () => null,
        findOrCreate: async () => ({ id: "user-3" }),
        ...memoryProfiles([]),
      },
    });
    const registered = await request(app)
      .post("/auth/register")
      .send({ username: "ana", email: "ana@example.org", password: "correct horse" });

    expect(registered.status).toBe(201);
    expect((await request(app).get("/auth/google/login")).status).toBe(404);
  });

  it("refuse une configuration Google incomplète", () => {
    expect(() => loadConfig({ ...env, GOOGLE_CLIENT_ID: "client" })).toThrow(/both/);
  });
});

describe("métriques", () => {
  const ana = { username: "ana", email: "ana@example.org", password: "correct horse" };

  it("compte les connexions par issue, sans donnée personnelle dans les labels", async () => {
    const { app } = setup();
    await request(app).post("/auth/register").send(ana);
    await request(app).post("/auth/login").send({ email: ana.email, password: ana.password });
    await request(app).post("/auth/login").send({ email: ana.email, password: "faux" });

    const metrics = await request(app).get("/metrics");

    expect(metrics.status).toBe(200);
    expect(metrics.text).toContain('auth_registrations_total{outcome="success",service="auth"} 1');
    expect(metrics.text).toContain('auth_login_attempts_total{method="password",outcome="success",service="auth"} 1');
    expect(metrics.text).toContain(
      'auth_login_attempts_total{method="password",outcome="invalid_credentials",service="auth"} 1',
    );
    expect(metrics.text).not.toContain(ana.email);
  });

  it("compte la réutilisation d'un refresh token", async () => {
    const { app } = setup();
    await request(app).post("/auth/register").send(ana);
    const login = await request(app).post("/auth/login").send({ email: ana.email, password: ana.password });
    const refresh = () =>
      request(app).post("/auth/token").send({ grant_type: "refresh_token", refresh_token: login.body.refresh_token });
    await refresh();
    await refresh();

    const metrics = await request(app).get("/metrics");

    expect(metrics.text).toContain('auth_token_refreshes_total{outcome="success",service="auth"} 1');
    expect(metrics.text).toContain('auth_token_refreshes_total{outcome="reused",service="auth"} 1');
  });
});
