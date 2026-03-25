import { FastifyInstance } from "fastify";
import { z } from "zod";
import { UserStore } from "../domain/store";
import { errors } from "@app/common-lib";

const Body = z.object({
  organizationId: z.string(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
}).refine(b => !!b.email || !!b.phone, { message: "phone or email required" });

export default async function route(app: FastifyInstance) {
  app.post("/v1/users", async (req, reply) => {
    const { organizationId, email, phone } = Body.parse(req.body ?? {});
    if (phone && UserStore.isPhoneTaken(phone)) throw errors.conflict("phone exists");
    if (email && UserStore.isEmailTaken(email)) throw errors.conflict("email exists");
    const user = UserStore.create({ organizationId, email, phone });
    return reply.code(201).send(user);
  });
}