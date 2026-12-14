import { collectDefaultMetrics, Counter, Histogram, Registry } from "prom-client";

export interface Metrics {
  registry: Registry;
  httpRequests: Counter<"method" | "route" | "status_code">;
  httpRequestDuration: Histogram<"method" | "route" | "status_code">;
}

// One registry per app (not the global one): each test builds its own app without
// "metric already registered" errors, and each service only exposes its own metrics.
export function createMetrics(service: string, { collectProcessMetrics = false } = {}): Metrics {
  const registry = new Registry();
  registry.setDefaultLabels({ service });
  // CPU, memory, event loop lag, GC… Only in the real process, not in tests (it starts timers).
  if (collectProcessMetrics) collectDefaultMetrics({ register: registry });

  // Labels only take values from a small, fixed set: route is the Express pattern
  // ("/channels/:id"), never the real URL, so no ids and no unbounded number of series.
  const httpRequests = new Counter({
    name: "http_requests_total",
    help: "HTTP requests handled, by method, route and status code",
    labelNames: ["method", "route", "status_code"] as const,
    registers: [registry],
  });
  const httpRequestDuration = new Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP request duration in seconds, by method, route and status code",
    labelNames: ["method", "route", "status_code"] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });

  return { registry, httpRequests, httpRequestDuration };
}
