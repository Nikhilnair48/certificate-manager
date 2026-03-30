import { FastifyInstance } from "fastify";
import { listTemplates } from "../repos/permissionRepo.js";
export default async function route(app: FastifyInstance) {
  app.get("/v1/roles/templates", async (_req, reply) => {
    const items = await listTemplates(); return reply.send({ items, count: items.length });
  });
}