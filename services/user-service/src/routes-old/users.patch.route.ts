import { FastifyInstance } from "fastify";
import { z } from "zod";
import { UserStore } from "../domain/store";
import { errors } from "@app/common-lib";

const Body = z.object({
  email: z.string().email().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});

export default async function route(app: FastifyInstance) {
  app.patch("/v1/users/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const patch = Body.parse(req.body ?? {});
    try {
      const u = UserStore.patch(id, patch);
      if (!u) return reply.code(404).send({ code: "NOT_FOUND" });
      return reply.send(u);
    } catch (e: any) {
      if (e.statusCode) return reply.code(e.statusCode).send({ code: "CONFLICT", message: e.message });
      throw e;
    }
  });
}