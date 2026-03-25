import { FastifyInstance } from "fastify";
import { UserStore } from "../domain/store";

export default async function route(app: FastifyInstance) {
  app.get("/v1/users/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const u = UserStore.get(id);
    if (!u) return reply.code(404).send({ code: "NOT_FOUND" });
    return reply.send(u);
  });
}