/**
 * Device auth pre-handler
 *
 * Accepts either:
 *   A) Authorization: Device <opaque>  → verify via stored metadata.tokenHash (if present)
 *   B) Authorization: Bearer <jwt>     → verify JWT; sub must be "device:<orgId>:<deviceId>"
 *
 * On success attaches (req as any).device = { orgId, deviceId }.
 */
import type { FastifyRequest } from "fastify";
import { errors, verifyAccess } from "@app/common-lib";
import { verifyDeviceToken } from "../repos/deviceRepo.js";

function readOrgDevice(req: FastifyRequest): { orgId: string; deviceId: string } {
  const b: any = req.body ?? {};
  const q: any = req.query ?? {};
  return {
    orgId: String(b.orgId ?? q.orgId ?? ""),
    deviceId: String(b.deviceId ?? q.deviceId ?? ""),
  };
}

export function requireDeviceAuth() {
  return async function (req: FastifyRequest) {
    const auth = String(req.headers["authorization"] ?? "");
    if (!auth) throw errors.unauthorized("missing Authorization header");

    const { orgId, deviceId } = readOrgDevice(req);
    if (!orgId || !deviceId) throw errors.validation("orgId and deviceId are required");

    const lower = auth.toLowerCase();

    // Path A: Device <opaque>
    if (lower.startsWith("device ")) {
      const token = auth.slice("device ".length).trim();
      if (!token) throw errors.unauthorized("missing device token");
      const { ok } = await verifyDeviceToken(orgId, deviceId, token);
      if (!ok) throw errors.unauthorized("invalid device token");
      (req as any).device = { orgId, deviceId };
      return;
    }

    // Path B: Bearer <jwt>
    if (lower.startsWith("bearer ")) {
      const jwt = auth.slice("bearer ".length).trim();
      if (!jwt) throw errors.unauthorized("missing bearer token");
      let claims: any;
      try {
        claims = verifyAccess(jwt); // throws if invalid/expired
      } catch {
        throw errors.unauthorized("invalid bearer token");
      }
      const expectedSub = `device:${orgId}:${deviceId}`;
      if (claims?.sub !== expectedSub) {
        throw errors.unauthorized("bearer token subject mismatch");
      }
      (req as any).device = { orgId, deviceId };
      return;
    }

    throw errors.unauthorized("unsupported auth scheme");
  };
}
