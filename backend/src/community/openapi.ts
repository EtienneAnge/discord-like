import { z } from "zod";
import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
  extendZodWithOpenApi,
} from "@asteasolutions/zod-to-openapi";

extendZodWithOpenApi(z);

// Each module registers its routes here
export const registry = new OpenAPIRegistry();

export const bearerAuth = registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
});

// RFC 9457 problem details, same format as the auth service
export const ProblemSchema = registry.register(
  "Problem",
  z.object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    detail: z.string(),
  }).openapi({ example: { type: "about:blank", title: "Not Found", status: 404, detail: "Community not found" } }),
);

export const json = (schema: z.ZodType, description = "OK") => ({
  description,
  content: { "application/json": { schema } },
});
export const error = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: ProblemSchema } },
});
export const body = (schema: z.ZodType) => ({
  body: { content: { "application/json": { schema } } },
});
export const idParam = z.object({ id: z.uuid() });

type Responses = Record<number, ReturnType<typeof json> | { description: string }>;

export function doc(
  tag: string,
  method: "get" | "post" | "patch" | "delete",
  path: string,
  summary: string,
  responses: Responses,
  request?: Record<string, unknown>,
) {
  registry.registerPath({
    method,
    path,
    tags: [tag],
    summary,
    security: [{ [bearerAuth.name]: [] }],
    ...(request && { request }),
    responses: { 401: error("Missing or invalid token"), ...responses },
  });
}

export function generateOpenApi() {
  return new OpenApiGeneratorV3(registry.definitions).generateDocument({
    openapi: "3.0.3",
    info: { title: "Community service", version: "1.0.0" },
    servers: [{ url: "/" }],
  });
}
