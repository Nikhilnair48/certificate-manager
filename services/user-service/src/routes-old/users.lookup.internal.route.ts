import { FastifyInstance } from "fastify";
import { z } from "zod";
import { assertS2S } from "@app/common-lib";
import { UserStore } from "../domain/store";

const Body = z.object({
  organizationId: z.string(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
}).refine(b => !!b.email || !!b.phone, { message: "email or phone required" });

export default async function route(app: FastifyInstance) {
  app.post("/v1/users/lookup", async (req, reply) => {
    assertS2S(req);
    const { organizationId, email, phone } = Body.parse(req.body ?? {});
    const user = email
      ? UserStore.findByOrgAndEmail(organizationId, email)
      : UserStore.findByOrgAndPhone(organizationId, phone!);
    if (!user) return reply.send({});
    return reply.send({ userId: user.id });
  });
}