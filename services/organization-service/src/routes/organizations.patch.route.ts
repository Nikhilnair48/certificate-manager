import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OrgStore } from '../domain/store.js';
const SecurityPolicy = z.object({
  requireMfaFor: z.enum(['NONE', 'ADMINS_ONLY', 'ALL_USERS']).optional(),
  allowedFactors: z.array(z.enum(['TOTP', 'SMS', 'EMAIL', 'BACKUP_CODE'])).optional(),
  backupCodesRequired: z.boolean().optional(),
}).partial();
const Body = z.object({
  name: z.string().min(1).optional(),
  tier: z.string().min(1).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  securityPolicy: SecurityPolicy.optional(),
});
export default async function route(app: FastifyInstance) {
  app.patch('/v1/organizations/:id', async (req, reply) => {
    try {
      const { id } = req.params as { id: string };
      const patch = Body.parse(req.body ?? {});
      const org = await OrgStore.patch(id, patch as any);
      if (!org) return reply.code(404).send({ code: 'NOT_FOUND' });
      return reply.send(org);
    } catch (e: any) {
      if (e.statusCode) return reply.code(e.statusCode).send({ code: 'CONFLICT', message: e.message });
      throw e;
    }
  });
}
