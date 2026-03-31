import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OrgStore } from '../domain/store';
import { allowServiceOr, requireMembersWrite } from '../authz';

const Body = z.object({
  role: z.enum(["OWNER","ADMIN","MEMBER"]).optional(),
  status: z.enum(["ACTIVE","DISABLED"]).optional(),
  loginFactorsRequired: z.array(z.enum(["SMS","EMAIL"])).optional(),
});

export default async function route(app: FastifyInstance) {
  app.patch("/v1/organizations/:id/memberships/:membershipId",
    { preHandler: [allowServiceOr(requireMembersWrite)] },
    async (req, reply) => {
    const { membershipId } = req.params as { id: string; membershipId: string };
    const patch = Body.parse(req.body ?? {});
    const m = await OrgStore.patchMember(membershipId, patch as any); // ensure this exists
    if (!m) return reply.code(404).send({ code: "NOT_FOUND" });
    return reply.send(m);
  });
}
