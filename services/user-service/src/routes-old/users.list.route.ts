import { FastifyInstance } from "fastify";
import { UserStore } from "../store";

export default async function route(app: FastifyInstance) {
  app.get("/v1/users", async (req, reply) => {
    const { phone, email } = (req.query as any) || {};
    const res = UserStore.list({ phone, email });
    return reply.send(res);
  });
}