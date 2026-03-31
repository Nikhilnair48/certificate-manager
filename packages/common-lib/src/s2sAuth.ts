import type { FastifyReply, FastifyRequest } from "fastify";
import { errors } from "./errors";


export const S2S_HEADER = "x-service-key";

export function s2sHeaders(serviceKey = process.env.SERVICE_KEY || "dev-service-key") {
  return { [S2S_HEADER]: serviceKey };
}

export function assertS2S(req: FastifyRequest, expected?: string) {
  // Treat headers as a string-indexed record to avoid TS7053 on dynamic keys
  const headers = req.headers as unknown as Record<string, string | string[] | undefined>;

  // Be forgiving about casing and arrays from Node's raw headers
  const raw =
    headers[S2S_HEADER] ??
    headers[S2S_HEADER.toLowerCase()] ??
    headers["X-Service-Key"] ??
    headers["x-service-key"];

  const provided = Array.isArray(raw) ? raw[0] : raw;

  const expectedKey = expected ?? process.env.SERVICE_KEY;
  if (!expectedKey || !provided || provided !== expectedKey) {
    throw errors.unauthorized("service key required or invalid");
  }
}