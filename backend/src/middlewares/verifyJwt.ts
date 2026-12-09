import type { NextFunction, Request, RequestHandler, Response } from "express";
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { problem } from "../auth/problem.js";

export type VerifyJwtOptions = ({ jwksUrl: string } | { keys: JWTVerifyGetKey }) & {
  issuer: string;
  audience: string;
};

function unauthorized(res: Response, detail: string): void {
  res.set("WWW-Authenticate", "Bearer");
  problem(res, 401, detail);
}

export function createVerifyJwt(options: VerifyJwtOptions): RequestHandler {
  const { issuer, audience } = options;
  const keys = "keys" in options ? options.keys : createRemoteJWKSet(new URL(options.jwksUrl));

  return async (req, res, next) => {
    const [scheme, token] = req.headers.authorization?.split(" ") ?? [];
    if (scheme?.toLowerCase() !== "bearer" || !token) return unauthorized(res, "Missing token");

    try {
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ["RS256"],
        issuer,
        audience,
        requiredClaims: ["sub", "exp"],
        clockTolerance: 5,
      });
      res.locals.userId = payload.sub;
    } catch (error) {
      if (error instanceof errors.JOSEError && error.code !== "ERR_JWKS_TIMEOUT" && error.code !== "ERR_JOSE_GENERIC") {
        return unauthorized(res, "Invalid or expired token");
      }
      req.log?.error(error, "unable to fetch signing keys");
      return problem(res, 503, "Authentication unavailable");
    }
    next();
  };
}

let handler: RequestHandler | undefined;

export function verifyJwt(req: Request, res: Response, next: NextFunction) {
  handler ??= createVerifyJwt({
    jwksUrl: process.env.AUTH_JWKS_URL ?? "http://localhost:3003/auth/.well-known/jwks.json",
    issuer: process.env.JWT_ISSUER ?? "auth-service",
    audience: process.env.JWT_AUDIENCE ?? "discord-like-api",
  });
  return handler(req, res, next);
}
