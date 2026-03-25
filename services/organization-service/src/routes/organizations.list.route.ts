import { FastifyInstance } from 'fastify';
import { OrgStore } from '../domain/store';

export default async function route(app: FastifyInstance) {
  app.get('/v1/organizations', async (req, reply) => {
    const { tier, status } = (req.query as any) || {};
    const res = OrgStore.list({ tier, status });
    return reply.send(res);
  });
}