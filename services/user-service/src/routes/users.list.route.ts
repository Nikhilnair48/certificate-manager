import { FastifyInstance } from 'fastify';
import { UserStore } from '../store.js';

export default async function route(app: FastifyInstance) {
  app.get('/v1/users', async (req, reply) => {
    const { status, orgId, phone, email } = (req.query as any) || {};
    const res = await UserStore.list({ status, orgId, phone, email });
    return reply.send(res);
  });
}
