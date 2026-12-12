// Writes openapi.community.json (npm run openapi:community)
import { writeFileSync } from "node:fs";
import "./communities.js"; // registers the routes
import "./channels.js";
import { generateOpenApi } from "./openapi.js";

writeFileSync("openapi.community.json", JSON.stringify(generateOpenApi(), null, 2) + "\n");
console.log("openapi.community.json generated");
