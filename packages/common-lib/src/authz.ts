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

export type PermFetcher = (orgId: string, userId: string) => Promise<string[]>;
export type OrgResolver = (req: FastifyRequest) => string | null;
export type UserResolver = (req: FastifyRequest) => string | null;

/**
 * buildRequireOrgPerms
 * - Optionally pass a custom permission fetcher (e.g., IAM client wrapper)
 * - Optionally override org/user resolvers per service
 *
 * Usage:
 *   const requireOrgPerms = buildRequireOrgPerms(
 *     (org, user) => iam.getEffectivePermissions(org, user),
 *     customResolveOrgId // optional
 *   );
 *   export const requireUsersWrite = requireOrgPerms(["users.write"]);
 */
export function buildRequireOrgPerms(
  fetchPerms?: PermFetcher,
  orgResolver?: OrgResolver,
  userResolver?: UserResolver
) {
  const client = fetchPerms ? null : new IAMClient();
  const getPerms =
    fetchPerms ??
    (async (o: string, u: string) => (client as IAMClient).getEffectivePermissions(o, u));

  const resolveOrg = orgResolver ?? resolveOrgId;
  const resolveUser = userResolver ?? resolveUserId;

  return (required: string[]) => {
    return async (req: FastifyRequest, reply: FastifyReply) => {
      const orgId = resolveOrg(req);
      const userId = resolveUser(req);

      // If no orgId is resolvable, skip enforcement (keeps current semantics).
      if (!orgId) return;

      if (!userId) {
        return reply
          .code(401)
          .send({ code: "UNAUTHENTICATED", message: "x-user-id header missing" });
      }

      let perms: string[];
      try {
        perms = await getPerms(orgId, userId);
      } catch (e: any) {
        return reply
          .code(502)
          .send({ code: "IAM_UNAVAILABLE", message: e?.message ?? "IAM error" });
      }

      const ok = required.every(r => perms.includes(r));
      if (!ok) {
        return reply
          .code(403)
          .send({ code: "FORBIDDEN", missing: required.filter(r => !perms.includes(r)) });
      }
      // else continue
    };
  };
}