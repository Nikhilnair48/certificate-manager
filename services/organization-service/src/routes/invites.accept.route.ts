import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OrgStore } from '../domain/store';

const Body = z.object({ token: z.string().min(1), userId: z.string().min(1) });

export default async function route(app: FastifyInstance) {
  app.post("/v1/invites/accept", async (req, reply) => {
    try {
      const { token, userId } = Body.parse(req.body ?? {});
      const res = await OrgStore.acceptInvite(token, userId);          // ensure this exists
      return reply.send(res);
    } catch (e: any) {
      if (e.statusCode) return reply.code(e.statusCode).send({ code: "CONFLICT", message: e.message });
      throw e;
    }
  });
}