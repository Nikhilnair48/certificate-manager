import type { FastifyReply, FastifyRequest } from "fastify";
import {
  IAMClient,
  buildRequireOrgPerms,
  assertS2S,
} from "@app/common-lib";

const iam = new IAMClient({
  baseUrl: process.env.IAM_BASE,
  serviceKey: process.env.SERVICE_KEY,
});

/** Allow S2S OR a given org-scoped guard */
export function allowServiceOr(guard: (req: FastifyRequest, reply: FastifyReply) => Promise<void>|void) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      // If a correct service key is present, bypass IAM checks
      assertS2S(req);
      return; // let the route handler run
    } catch {
      // No/invalid service key → fall back to the provided guard
      return guard(req, reply);
    }
  };
}

// Build org-scoped guards using IAM effective-permissions
const requireOrgPerms = buildRequireOrgPerms(
  (orgId: string, userId: string) => iam.getEffectivePermissions(orgId, userId)
);

export const requireOrgRead      = requireOrgPerms(["org.read"]);
export const requireOrgWrite     = requireOrgPerms(["org.write"]);
export const requireMembersRead  = requireOrgPerms(["iam.members.read"]);
export const requireMembersWrite = requireOrgPerms(["iam.members.write"]);

// Classic S2S-only guard (kept for admin-only endpoints you might add later)
export function requireServiceOnly(req: FastifyRequest, reply: FastifyReply, done: (err?: any) => void) {
  try { assertS2S(req); done(); }
  catch (e: any) { reply.code(e?.statusCode ?? 401).send({ code: "UNAUTHORIZED", message: e?.message || "service key required or invalid" }); }
}