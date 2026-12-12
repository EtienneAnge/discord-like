// Writes openapi.json (npm run openapi)
import { writeFileSync } from "node:fs";
import "./communities.js"; // registers the routes
import "./channels.js";
import { generateOpenApi } from "./openapi.js";

writeFileSync("openapi.json", JSON.stringify(generateOpenApi(), null, 2) + "\n");
console.log("openapi.json generated");
