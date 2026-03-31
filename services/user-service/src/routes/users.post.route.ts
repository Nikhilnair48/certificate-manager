import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { UserStore } from '../store.js';
import { requireUsersWrite } from '../authz.js';

const Body = z.object({
  email: z.string().email(),
  name: z.string().min(1).optional(),
  phone: z.string().min(3).optional(),
  status: z.enum(['ACTIVE','INVITED','DEACTIVATED']).optional(),
  orgId: z.string().min(1).optional(),
});

export default async function route(app: FastifyInstance) {
  app.post('/v1/users', { preHandler: [requireUsersWrite] }, async (req, reply) => {
    const { email, name, phone, status, orgId } = Body.parse(req.body ?? {});
    const u = await UserStore.create(email, phone ?? "", name ?? null, status, orgId ?? null);
    return reply.code(201).send(u);
  });
}