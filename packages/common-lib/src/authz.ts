// packages/common-lib/src/authz.ts
import type { FastifyReply, FastifyRequest } from "fastify";
import { IAMClient } from "./iamClient.js";

// Default resolvers
export function resolveOrgId(req: FastifyRequest): string | null {
  // 1) params :id or :orgId
  const p = (req.params as any) ?? {};
  const paramsId = (p.id as string | undefined) ?? (p.orgId as string | undefined) ?? null;

  // 2) header
  const h = (req.headers["x-org-id"] as string | undefined) ?? null;

  // 3) body/query
  // @ts-expect-error probing common shapes deliberately
  const b = req.body?.orgId as string | undefined;
  const q = (req.query as any)?.orgId as string | undefined;

  return paramsId ?? h ?? b ?? q ?? null;
}

export function resolveUserId(req: FastifyRequest): string | null {
  const h = (req.headers["x-user-id"] as string | undefined) ?? null;
  return h ?? null;
}