import { STATUS_CODES } from "node:http";
import type { Response } from "express";

export function problem(res: Response, status: number, detail: string): void {
  res
    .status(status)
    .type("application/problem+json")
    .json({ type: "about:blank", title: STATUS_CODES[status], status, detail });
}
