import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OrgStore } from '../domain/store.js';
const Body = z.object({ name: z.string().min(1), tier: z.string().min(1) });
export default async function route(app: FastifyInstance) {
  app.post('/v1/organizations', async (req, reply) => {
    const { name, tier } = Body.parse(req.body ?? {});
    const org = await OrgStore.create(name, tier);
    return reply.code(201).send(org);
  });
}
