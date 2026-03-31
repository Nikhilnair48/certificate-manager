import { FastifyInstance } from 'fastify';
import { requireUsersRead } from '../authz.js';

export default async function route(app: FastifyInstance) {
  app.get('/v1/users', { preHandler: [requireUsersRead] }, async (req, reply) => {
    const q = (req.query ?? {}) as any;
    const filters: { phone?: string; email?: string; status?: string; orgId?: string } = {};
    if (q.phone)  filters.phone  = String(q.phone);
    if (q.email)  filters.email  = String(q.email);
    if (q.status) filters.status = String(q.status);
    if (q.orgId)  filters.orgId  = String(q.orgId);

    const { UserStore } = await import('../store.js');
    const rows = await UserStore.list(filters);
    return reply.send(rows);
  });
}