import { FastifyInstance } from "fastify";
import { listPermissions } from "../repos/permissionRepo.js";
export default async function route(app: FastifyInstance) {
  app.get("/v1/permissions", async (_req, reply) => {
    const items = await listPermissions(); return reply.send({ items, count: items.length });
  });
}