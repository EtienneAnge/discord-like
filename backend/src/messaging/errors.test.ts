import express from "express";
import { pino } from "pino";
import { pinoHttp } from "pino-http";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { errorHandler, HttpError, notFoundHandler } from "./errors.js";

// Mini-application de test : une route par type d'erreur, puis les deux gestionnaires,
// dans le même ordre que dans la vraie application.
function buildApp(lines: string[] = []) {
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "info" }, { write: (line: string) => void lines.push(line) }) }));

  app.get("/http-error", () => {
    throw new HttpError(403, "Only the author can edit this message");
  });
  app.get("/validation-error", () => {
    z.object({ content: z.string().min(1) }).parse({ content: "" });
  });
  app.get("/unexpected-error", async () => {
    throw new Error("password authentication failed for user messaging");
  });
  app.get("/unauthorized-error", () => {
    throw new HttpError(401, "Invalid or expired token");
  });
  app.get("/dependency-error", () => {
    throw new HttpError(503, "Community service unavailable", {
      cause: new Error("connect ECONNREFUSED 127.0.0.1:3001"),
    });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

describe("errorHandler", () => {
  it("transforme une HttpError en réponse problem+json avec son code", async () => {
    const response = await request(buildApp()).get("/http-error");

    expect(response.status).toBe(403);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    expect(response.body).toEqual({
      type: "about:blank",
      title: "Forbidden",
      status: 403,
      detail: "Only the author can edit this message",
    });
  });

  it("ajoute l'en-tête WWW-Authenticate à une HttpError 401, comme verifyJwt", async () => {
    const response = await request(buildApp()).get("/unauthorized-error");

    expect(response.status).toBe(401);
    expect(response.headers["www-authenticate"]).toBe("Bearer");
  });

  it("n'ajoute pas WWW-Authenticate aux autres HttpError", async () => {
    const response = await request(buildApp()).get("/http-error");

    expect(response.headers["www-authenticate"]).toBeUndefined();
  });

  it("répond 400 en nommant le champ invalide quand la validation zod échoue", async () => {
    const response = await request(buildApp()).get("/validation-error");

    expect(response.status).toBe(400);
    expect(response.body.detail).toContain("content");
  });

  it("répond 500 sans aucun détail technique pour une erreur imprévue (même async)", async () => {
    const response = await request(buildApp()).get("/unexpected-error");

    expect(response.status).toBe(500);
    expect(response.body.detail).toBe("Internal server error");
    expect(JSON.stringify(response.body)).not.toContain("password");
  });

  it("journalise l'erreur imprévue en entier pour pouvoir la corriger", async () => {
    const lines: string[] = [];

    await request(buildApp(lines)).get("/unexpected-error");

    await vi.waitFor(() => expect(lines.join("\n")).toContain("password authentication failed"));
  });

  it("journalise une HttpError 5xx avec sa cause, sans l'envoyer au client", async () => {
    const lines: string[] = [];

    const response = await request(buildApp(lines)).get("/dependency-error");

    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain("ECONNREFUSED");
    await vi.waitFor(() => expect(lines.join("\n")).toContain("ECONNREFUSED"));
  });
});

describe("notFoundHandler", () => {
  it("répond 404 problem+json pour une route inconnue", async () => {
    const response = await request(buildApp()).get("/nexiste-pas");

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    expect(response.body.detail).toBe("Resource not found");
  });
});
