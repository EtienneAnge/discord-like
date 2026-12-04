import { z } from "zod";
import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
  extendZodWithOpenApi,
} from "@asteasolutions/zod-to-openapi";

extendZodWithOpenApi(z);

// Each module registers its routes here
export const registry = new OpenAPIRegistry();

// TODO: switch to bearer JWT once auth is done
export const userAuth = registry.registerComponent("securitySchemes", "userId", {
  type: "apiKey",
  in: "header",
  name: "x-user-id",
});

export const ErrorSchema = registry.register(
  "Error",
  z.object({ error: z.unknown() }).openapi({ example: { error: "Unauthorized" } }),
);

export function generateOpenApi() {
  return new OpenApiGeneratorV3(registry.definitions).generateDocument({
    openapi: "3.0.3",
    info: { title: "Discord-like API", version: "1.0.0" },
    servers: [{ url: "/" }],
  });
}
