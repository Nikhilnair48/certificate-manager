import { FastifyInstance } from "fastify";
import { UserStore } from "../domain/store";

export default async function route(app: FastifyInstance) {
  app.post("/v1/users/:id/deactivate", async (req, reply) => {
    const { id } = req.params as { id: string };
    const u = UserStore.deactivate(id);
    if (!u) return reply.code(404).send({ code: "NOT_FOUND" });
    return reply.send({ ok: true });
  });
}