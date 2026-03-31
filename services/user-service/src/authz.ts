import type { FastifyReply, FastifyRequest } from "fastify";
import { IAMClient, buildRequireOrgPerms } from "@app/common-lib";

// Single IAM client instance for this service
const iam = new IAMClient({
  baseUrl: process.env.IAM_BASE,
  serviceKey: process.env.SERVICE_KEY,
});

// Compose preHandlers for common permissions
const requireOrgPerms = buildRequireOrgPerms((orgId: string, userId: string) => iam.getEffectivePermissions(orgId, userId));

export const requireUsersRead  = requireOrgPerms(["users.read"]);
export const requireUsersWrite = requireOrgPerms(["users.write"]);

// (Optional) expose for other services/routes later
export function resolveOrgId(req: FastifyRequest) {
  // re-export if route authors want to use it directly
  // @ts-ignore - drawn from common-lib logic
  return (req.headers["x-org-id"] as string) ?? req.body?.orgId ?? (req.query as any)?.orgId ?? null;
}