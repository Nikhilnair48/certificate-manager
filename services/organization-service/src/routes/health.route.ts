import { FastifyInstance } from 'fastify';
export default async function route(app: FastifyInstance) {
  app.get('/v1/health', async () => ({ ok: true }));
}
