import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { newId, createLogger } from "@app/common-lib";
import { orgForPledge, putSession, upsertDevice } from "../store.js";
import type { Voucher, Session } from "../models.js";

const log = createLogger("registrar");

export default async function route(app: FastifyInstance) {
  const Body = z.object({
    pledgeId: z.string().min(3),
    manufacturer: z.string().optional(), // placeholder
    nonce: z.string().optional()
  });

  app.post("/v1/brski/pledge/start", async (req, reply) => {
    const { pledgeId, nonce: providedNonce } = Body.parse(req.body);
    // In a real flow, we’d verify manufacturer IDevID & MASA; here we stub.
    const orgId = orgForPledge(pledgeId);
    const ttlMin = Number(process.env.VOUCHER_TTL_MINUTES || 10);
    const nonce = providedNonce || newId("nonce");
    const voucher: Voucher = {
      pledgeId,
      orgId,
      nonce,
      expiresAt: new Date(Date.now() + ttlMin * 60_000).toISOString(),
      masaSignature: "stub:dev"
    };
    const session: Session = {
      sessionId: newId("sess"),
      voucher,
      state: "VOUCHER_ISSUED",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    putSession(session);
    upsertDevice({
      deviceId: pledgeId,
      orgId,
      status: "VOUCHER_VERIFIED",
      lastEvent: `voucher-issued:${session.sessionId}`
    });
    log.info({ pledgeId, orgId, sessionId: session.sessionId }, "voucher issued (stub)");
    return reply.send({ sessionId: session.sessionId, voucher });
  });
}