import type { FastifyInstance } from "fastify";
import { getDevice } from "../store.js";
import { errors } from "@app/common-lib";

export default async function route(app: FastifyInstance) {
  app.get("/v1/devices/:id", async (req, reply) => {
    const id = (req.params as any).id;
    const d = getDevice(id);
    if (!d) throw errors.notFound();
    return reply.send(d);
  });
}