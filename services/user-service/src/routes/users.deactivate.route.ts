import { FastifyInstance } from 'fastify';
import { UserStore } from '../store.js';

export default async function route(app: FastifyInstance) {
  app.post('/v1/users/:id/deactivate', async (req, reply) => {
    const { id } = req.params as { id: string };
    const u = await UserStore.deactivate(id);
    if (!u) return reply.code(404).send({ code: 'NOT_FOUND' });
    return reply.send(u);
  });
}
