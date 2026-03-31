import { FastifyInstance } from 'fastify';
import { requireUsersWrite } from '../authz.js';

export default async function route(app: FastifyInstance) {
  app.post('/v1/users/:id/deactivate', { preHandler: [requireUsersWrite] }, async (req, reply) => {
    const { id } = req.params as any;
    const { UserStore } = await import('../store.js');
    const u = await UserStore.deactivate(id);
    if (!u) return reply.code(404).send({ code: 'NOT_FOUND' });
    return reply.send(u);
  });
}