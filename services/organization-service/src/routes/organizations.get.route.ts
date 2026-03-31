import { FastifyInstance } from "fastify";
import { OrgStore } from "../domain/store";
import { requireOrgRead } from "../authz";

export default async function route(app: FastifyInstance) {
  app.get("/v1/organizations/:id", { preHandler: [requireOrgRead] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const org = await OrgStore.getOrg(id);            // ensure this exists in store.ts
    if (!org) return reply.code(404).send({ code: "NOT_FOUND" });
    return reply.send(org);
  });
}