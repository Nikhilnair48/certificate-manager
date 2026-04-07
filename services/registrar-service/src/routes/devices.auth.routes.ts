/**
 * Device authentication routes (JWT Bearer)
 * - POST /v1/devices/auth/token   -> { accessToken, refreshToken, expiresIn, tokenType: "Bearer" }
 * - POST /v1/devices/auth/refresh -> { accessToken, refreshToken, expiresIn, tokenType: "Bearer" }
 *
 * Validates device existence and shared secret stored in registrar.devices.metadata.secret
 * accessToken carries sub="device:<orgId>:<deviceId>", org=<orgId>, role="ORG_USER", sid="sess_<id>"
 *
 * Use with device APIs as:
 *   Authorization: Bearer <accessToken>
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { errors, newId } from "@app/common-lib";
import { issueTokens, verifyRefresh } from "@app/common-lib";
import { getDevice } from "../repos/deviceRepo.js";

function getStoredSecret(meta: any): string | null {
  if (!meta || typeof meta !== "object") return null;
  const s = meta.secret;
  return typeof s === "string" && s.trim() ? s.trim() : null;
}

function buildClaims(orgId: string, deviceId: string) {
  return {
    sub: `device:${orgId}:${deviceId}`,
    org: orgId,
    role: "ORG_USER" as const,
    sid: newId("sess"),
  };
}

const TokenBody = z.object({
  orgId: z.string().min(1),
  deviceId: z.string().min(1),
  secret: z.string().min(1),
});

const RefreshBody = z.object({
  refreshToken: z.string().min(10),
});

function approxExpiresInSeconds(): number {
  const raw = process.env.ACCESS_TTL ?? "15m";
  const m = /^(\d+)\s*(s|m|h|d)?$/i.exec(raw);
  if (!m) return 900;
  const n = Number(m[1] || 0);
  const u = (m[2] || "m").toLowerCase();
  const mul = u === "s" ? 1 : u === "m" ? 60 : u === "h" ? 3600 : u === "d" ? 86400 : 60;
  return Math.max(30, n * mul);
}

export default async function route(app: FastifyInstance) {
  // Issue device tokens (no admin auth; uses shared secret)
  app.post("/v1/devices/auth/token", async (req, reply) => {
    const { orgId, deviceId, secret } = TokenBody.parse(req.body ?? {});
    const row = await getDevice(orgId, deviceId);
    if (!row) throw errors.notFound("device not found");
    const stored = getStoredSecret(row.metadata);
    if (!stored || stored !== secret) throw errors.unauthorized("invalid device secret");

    const claims = buildClaims(orgId, deviceId);
    const { accessToken, refreshToken } = issueTokens(claims);
    return reply.send({
      accessToken,
      refreshToken,
      expiresIn: approxExpiresInSeconds(),
      tokenType: "Bearer",
    });
  });

  // Refresh device access token
  app.post("/v1/devices/auth/refresh", async (req, reply) => {
    const { refreshToken } = RefreshBody.parse(req.body ?? {});
    let parsed: { sid: string; sub: string };
    try {
      parsed = verifyRefresh(refreshToken) as any;
    } catch {
      throw errors.unauthorized("invalid refresh token");
    }

    const sub = parsed.sub || "";
    const parts = sub.split(":");
    if (parts.length !== 3 || parts[0] !== "device") {
      throw errors.unauthorized("invalid refresh subject");
    }
    const [, orgId, deviceId] = parts as [string, string, string];

    // Optional: ensure device still exists
    const row = await getDevice(orgId, deviceId);
    if (!row) throw errors.notFound("device not found");

    const claims = buildClaims(orgId, deviceId);
    const { accessToken, refreshToken: newRefresh } = issueTokens(claims);
    return reply.send({
      accessToken,
      refreshToken: newRefresh,
      expiresIn: approxExpiresInSeconds(),
      tokenType: "Bearer",
    });
  });
}
