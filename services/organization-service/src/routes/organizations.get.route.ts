import { FastifyInstance } from 'fastify';
import { OrgStore } from '../domain/store.js';
export default async function route(app: FastifyInstance) {
  app.get('/v1/organizations/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const o = await OrgStore.get(id);
    if (!o) return reply.code(404).send({ code: 'NOT_FOUND' });
    return reply.send(o);
  });
}
