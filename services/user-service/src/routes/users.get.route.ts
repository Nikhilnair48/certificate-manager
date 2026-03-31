import { FastifyInstance } from 'fastify';
import { requireUsersRead } from '../authz.js';

export default async function route(app: FastifyInstance) {
  app.get('/v1/users/:id', { preHandler: [requireUsersRead] }, async (req, reply) => {
    const { id } = req.params as any;
    const { UserStore } = await import('../store.js');
    const u = await UserStore.get(id);
    if (!u) return reply.code(404).send({ code: 'NOT_FOUND' });
    return reply.send(u);
  });
}