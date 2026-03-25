import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { InviteStore } from '../domain/store';

const Body = z.object({ userId: z.string() });

export default async function route(app: FastifyInstance) {
  app.post('/v1/invites/:token/accept', async (req, reply) => {
    const { token } = req.params as { token: string };
    const { userId } = Body.parse(req.body ?? {});
    try {
      const m = InviteStore.accept(token, userId);
      return reply.send(m);
    } catch (e: any) {
      if (e.statusCode) return reply.code(e.statusCode).send({ code: 'EXPIRED', message: e.message });
      throw e;
    }
  });
}