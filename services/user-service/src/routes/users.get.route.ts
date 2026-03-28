import { FastifyInstance } from 'fastify';
import { UserStore } from '../store.js';

export default async function route(app: FastifyInstance) {
  app.get('/v1/users/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const u = await UserStore.get(id);
    if (!u) return reply.code(404).send({ code: 'NOT_FOUND' });
    return reply.send(u);
  });
}
