/**
 * Device Enrollment — Submit CSR
 * POST /v1/devices/enroll/submit-csr
 *
 * Flow:
 *  - Validates enrollment session (created by /start, proven by /prove)
 *  - Validates CSR identity: CN=device:<deviceId>, O=<orgId> (strict for demo)
 *  - Calls PKI /v1/certificates/issue (S2S) to mint cert
 *  - Updates registrar.devices snapshot (+ last_enrolled_at, last_cert_*),
 *    generates a deviceToken, stores its hash in metadata, returns token + certs
 *
 * No schema changes. Uses registrar.sessions and public.device_certificates.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import axios from "axios";
import forge from "node-forge";
import crypto from "node:crypto";
import { createLogger, errors, s2sHeaders } from "@app/common-lib";
import { getSession, consumeSession } from "../repos/sessionRepo.js";
import { upsertDevice, setDeviceToken } from "../repos/deviceRepo.js";

const log = createLogger("registrar:submit-csr");

const Body = z.object({
  sessionId: z.string().min(8),
  csrPem: z.string().min(50),
});

export default async function route(app: FastifyInstance) {
  app.post("/v1/devices/enroll/submit-csr", async (req, reply) => {
    const { sessionId, csrPem } = Body.parse(req.body ?? {});

    // --- 1) Session checks ---
    const sess = await getSession(sessionId);
    if (!sess) return reply.code(404).send({ code: "SESSION_NOT_FOUND" });
    if (new Date(sess.expires_at).getTime() <= Date.now()) {
      return reply.code(410).send({ code: "SESSION_EXPIRED" });
    }
    const orgId = sess.org_id;
    const deviceId = sess.device_id;

    // --- 2) CSR identity policy (strict for demo) ---
    try {
      const csr = forge.pki.certificationRequestFromPem(csrPem);
      if (!csr.verify()) {
        return reply.code(400).send({ code: "CSR_INVALID", reason: "VERIFY_FAILED" });
      }
      // Subject must include CN=device:<deviceId> and O=<orgId>
      const subj = csr.subject.attributes || [];
      const CN = subj.find((a) => a.name === "commonName")?.value;
      const O  = subj.find((a) => a.name === "organizationName")?.value;

      if (CN !== `device:${deviceId}` || O !== orgId) {
        return reply.code(400).send({
          code: "CSR_INVALID",
          reason: "SUBJECT_MISMATCH",
          expected: { CN: `device:${deviceId}`, O: orgId },
          got: { CN, O },
        });
      }
      // SANs allowed but not required for demo; skip strict SAN checks.
    } catch (e) {
      return reply.code(400).send({ code: "CSR_INVALID", reason: "PARSE_FAILED" });
    }

    // --- 3) Call PKI to issue ---
    const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";
    const PKI_URL = process.env.PKI_URL || "http://localhost:4010";

    let payload: { certPem: string; chainPem: string; meta: { serial: string; notAfter: string } };
    try {
      const r = await axios.post(
        `${PKI_URL}/v1/certificates/issue`,
        { orgId, deviceId, csrPem },
        { headers: s2sHeaders(SERVICE_KEY) }
      );
      payload = r.data as any;
    } catch (e: any) {
      const status = e?.response?.status;
      if (status === 400) throw errors.validation(e.response?.data?.message || "issue failed");
      log.error({ err: e }, "pki issue failed");
      throw errors.provider(e?.message || "upstream pki error");
    }

    // --- 4) Update snapshot & consume session ---
    await upsertDevice({
      orgId,
      deviceId,
      serial: payload.meta?.serial,
      notAfter: payload.meta?.notAfter,
    });
    await consumeSession(sessionId);

    // --- 5) Generate device token & persist hash in metadata ---
    const token = mintDeviceToken();
    const hash = sha256_b64url(token);
    await setDeviceToken(orgId, deviceId, {
      tokenHash: hash,
      issuedAt: new Date().toISOString(),
      // For demo we keep token non-expiring; you can set an expiresAt here if desired.
      expiresAt: null,
    });

    return reply.code(201).send({
      orgId,
      deviceId,
      certPem: payload.certPem,
      chainPem: payload.chainPem,
      serial: payload.meta?.serial,
      notAfter: payload.meta?.notAfter,
      deviceToken: token, // <-- only shown once
    });
  });
}

/** Opaque token: "dtk_<8>.<base64url 32>" */
function mintDeviceToken(): string {
  const id = crypto.randomBytes(4).toString("hex");
  const secret = crypto.randomBytes(32).toString("base64url");
  return `dtk_${id}.${secret}`;
}
function sha256_b64url(s: string): string {
  return crypto.createHash("sha256").update(s).digest("base64url");
}