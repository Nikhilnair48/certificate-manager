import { FastifyInstance } from "fastify";
import { getEffectivePermissions } from "../repos/effectiveRepo.js";
export default async function route(app: FastifyInstance) {
  app.get("/v1/_s2s/organizations/:orgId/effective-permissions/:userId", async (req, reply) => {
    const { orgId, userId } = req.params as any;
    const key = req.headers["x-service-key"];
    console.log(`${orgId} ${userId} ${key}`);
    if (!key || String(key) !== (process.env.SERVICE_KEY || "dev-service-key")) return reply.code(401).send({ code: "UNAUTHORIZED" });
    const { permissions, aclVersion } = await getEffectivePermissions(orgId, userId);
    return reply.send({ orgId, userId, permissions, aclVersion });
  });
}