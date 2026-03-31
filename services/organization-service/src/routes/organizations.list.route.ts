import { FastifyInstance } from "fastify";
import { OrgStore } from "../domain/store";
import { requireServiceOnly } from "../authz";

export default async function route(app: FastifyInstance) {
  app.get("/v1/organizations", { preHandler: [requireServiceOnly] }, async (_req, reply) => {
    const rows = await OrgStore.listOrgs();           // ensure this exists
    return reply.send(rows);
  });
}