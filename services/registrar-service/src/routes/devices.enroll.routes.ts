/**
 * Device Enrollment (Start + Prove)
 * - POST /v1/devices/enroll/start   → issues nonce (ttl), ensures K_org
 * - POST /v1/devices/enroll/prove   → verifies HMAC proof, returns session for CSR
 *
 * Data:
 * - Uses registrar.sessions (existing) with status='PENDING' until CSR is submitted.
 * - No schema changes; K_org is persisted in organizations.security_policy (JSONB).
 *
 * Security:
 * - K_org (base64url, 32 bytes) → K_dev = HMAC_SHA256(K_org, deviceId)
 * - proof = HMAC_SHA256(K_dev, "<nonce>||<deviceId>") in base64url
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import crypto from "node:crypto";
import { errors, createLogger } from "@app/common-lib";
import { getDevice } from "../repos/deviceRepo.js";
import { createSession, getSession } from "../repos/sessionRepo.js";
import { ensureOrgBootstrapKey } from "../repos/orgRepo.js";
import {
  hmacSha256_b64url,
  timingSafeEq_b64url,
} from "../lib/crypto.js";

const log = createLogger("registrar:enroll");

const Algo = "hmac-sha256-v1";
const NONCE_TTL_SEC = Number(process.env.ENROLL_NONCE_TTL_SEC || 300); // 5 minutes

export default async function route(app: FastifyInstance) {
  // -----------------------------
  // API 1 — Start enrollment
  // -----------------------------
  const StartBody = z.object({
    orgId: z.string().min(1),
    deviceId: z.string().min(1),
  });

  app.post("/v1/devices/enroll/start", async (req, reply) => {
    const { orgId, deviceId } = StartBody.parse(req.body ?? {});
    // Strict: device must exist (per spec)
    const dev = await getDevice(orgId, deviceId);
    if (!dev) return reply.code(404).send({ code: "ORG_OR_DEVICE_UNKNOWN" });

    // Ensure K_org exists (one-time)
    await ensureOrgBootstrapKey(orgId).catch((e) => {
      log.error({ err: e, orgId }, "ensure K_org failed");
      throw errors.provider("policy init failed");
    });

    const sessionId = crypto.randomBytes(16).toString("hex");
    const nonce = crypto.randomBytes(16).toString("base64url"); // base64url for transport

    const { expiresAt } = await createSession({
      sessionId,
      orgId,
      deviceId,
      nonce,
      ttlSec: NONCE_TTL_SEC,
    });

    return reply.send({
      nonce,
      algo: Algo,
      expiresAt,
      // sessionId is NOT returned here by design; the device submits it in prove
      // if your client wants it earlier, include `sessionId` here too.
      sessionId,
    });
  });

  // -----------------------------
  // API 2 — Prove identity (HMAC)
  // -----------------------------
  const ProveBody = z.object({
    orgId: z.string().min(1),
    deviceId: z.string().min(1),
    sessionId: z.string().min(8),
    nonce: z.string().min(8),
    proof: z.string().min(10), // base64url
    algo: z.literal(Algo),
  });

  app.post("/v1/devices/enroll/prove", async (req, reply) => {
    const { orgId, deviceId, sessionId, nonce, proof } = ProveBody.parse(req.body ?? {});
    // Verify session & TTL
    const sess = await getSession(sessionId);
    if (!sess) return reply.code(404).send({ code: "SESSION_NOT_FOUND" });
    if (sess.org_id !== orgId || sess.device_id !== deviceId)
      return reply.code(403).send({ code: "TOKEN_SUBJECT_MISMATCH" });
    if (sess.nonce !== nonce)
      return reply.code(400).send({ code: "NONCE_MISMATCH" });
    if (new Date(sess.expires_at).getTime() <= Date.now())
      return reply.code(410).send({ code: "NONCE_EXPIRED" });

    // Derive K_dev and verify proof
    const K_org = await ensureOrgBootstrapKey(orgId);
    const K_dev = hmacSha256_b64url(K_org, deviceId); // HMAC(K_org, deviceId) as base64url key
    const data = `${nonce}||${deviceId}`;
    const expected = hmacSha256_b64url(K_dev, data);

    if (!timingSafeEq_b64url(proof, expected)) {
      return reply.code(401).send({ code: "PROOF_INVALID" });
    }

    // We keep session PENDING until CSR is submitted (submit-csr will consume).
    // Return CSR hint per spec (server policy)
    const csrHint = {
      subject: { CN: `device:${deviceId}`, O: orgId },
      // SAN guidance (if your device supports SANs):
      san: { dns: [] as string[] }
    };

    return reply.code(201).send({
      sessionId,
      expiresAt: sess.expires_at,
      csrHint
    });
  });
}