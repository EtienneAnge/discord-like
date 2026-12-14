import { createHash, randomBytes } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { Config } from "./config.js";
import type { AuthMetrics } from "./metrics.js";
import { problem } from "./problem.js";
import type { Sessions } from "./sessions.js";
import { EmailAlreadyUsedError, type UserRepository } from "./users.js";

const COOKIE = "oauth";
const COOKIE_LIFETIME_MS = 10 * 60 * 1000;

const callbackSchema = z.object({
  state: z.string().min(1),
  code: z.string().min(1).optional(),
  error: z.string().optional(),
});
const tokenSchema = z.object({ access_token: z.string() });
const profileSchema = z.object({
  sub: z.string().min(1),
  email: z.email(),
  email_verified: z.boolean().optional(),
  name: z.string().optional(),
  picture: z.url().optional(),
});

const randomToken = () => randomBytes(32).toString("base64url");

function readCookie(req: Request, name: string): string | undefined {
  const pairs = req.headers.cookie?.split(";") ?? [];
  const pair = pairs.map((p) => p.trim()).find((p) => p.startsWith(`${name}=`));
  return pair?.slice(name.length + 1);
}

async function fetchJson(url: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Google answered ${response.status}`);
  return response.json();
}

export interface GoogleDependencies {
  config: Config;
  users: UserRepository;
  sessions: Sessions;
  metrics: AuthMetrics;
}

export function googleRouter({ config, users, sessions, metrics }: GoogleDependencies): Router {
  const router = Router();
  const count = (outcome: string) => metrics.loginAttempts.inc({ method: "google", outcome });
  const cookieOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.REDIRECT_URI.startsWith("https://"),
    path: "/auth",
  };

  const backToFront = (res: Response, params: Record<string, string>) =>
    res.redirect(`${config.FRONT_URL}/login#${new URLSearchParams(params)}`);

  router.get("/login", (_req, res) => {
    const state = randomToken();
    const verifier = randomToken();
    const url = new URL(config.GOOGLE_AUTH_URL);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: config.GOOGLE_CLIENT_ID!,
      redirect_uri: config.REDIRECT_URI,
      scope: "openid email profile",
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    }).toString();

    res.cookie(COOKIE, `${state}.${verifier}`, { ...cookieOptions, maxAge: COOKIE_LIFETIME_MS });
    res.set("Cache-Control", "no-store").redirect(url.toString());
  });

  router.get("/callback", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const query = callbackSchema.safeParse(req.query);
    if (!query.success) {
      count("invalid_input");
      return problem(res, 400, "Missing or invalid parameters");
    }

    const [state, verifier] = readCookie(req, COOKIE)?.split(".") ?? [];
    if (!verifier || state !== query.data.state) {
      count("invalid_state");
      return problem(res, 400, "Invalid or expired sign-in attempt");
    }
    res.clearCookie(COOKIE, cookieOptions);

    if (query.data.error) {
      count("refused");
      return backToFront(res, { error: "refused" });
    }
    if (!query.data.code) {
      count("invalid_input");
      return problem(res, 400, "Missing code");
    }

    let profile: z.infer<typeof profileSchema>;
    try {
      const { access_token } = tokenSchema.parse(
        await fetchJson(config.GOOGLE_TOKEN_URL, {
          method: "POST",
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code: query.data.code,
            redirect_uri: config.REDIRECT_URI,
            client_id: config.GOOGLE_CLIENT_ID!,
            client_secret: config.GOOGLE_CLIENT_SECRET!,
            code_verifier: verifier,
          }),
        }),
      );
      profile = profileSchema.parse(
        await fetchJson(config.GOOGLE_USERINFO_URL, {
          headers: { authorization: `Bearer ${access_token}` },
        }),
      );
    } catch (error) {
      count("provider_error");
      req.log.error(error, "exchange with Google failed");
      return problem(res, 502, "Sign-in with Google failed");
    }
    if (profile.email_verified !== true) {
      count("email_unverified");
      return problem(res, 403, "Email not verified by Google");
    }

    const email = profile.email.toLowerCase();
    const username = (profile.name?.trim() || email.split("@")[0]!).slice(0, 32);
    let user: { id: string };
    try {
      user = await users.findOrCreate({
        sub: profile.sub,
        email,
        username,
        avatarUrl: profile.picture ?? null,
      });
    } catch (error) {
      if (error instanceof EmailAlreadyUsedError) {
        count("email_taken");
        return backToFront(res, { error: "email_taken" });
      }
      throw error;
    }

    count("success");
    req.log.info({ userId: user.id }, "token issued");
    backToFront(res, { ...(await sessions.start(user.id)) });
  });

  return router;
}
