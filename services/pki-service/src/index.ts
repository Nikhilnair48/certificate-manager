import 'dotenv/config';
import Fastify from 'fastify';
import { z } from 'zod';
import { createLogger, errors, assertS2S, buildRequireOrgPerms } from '@app/common-lib';
import { loadOrCreateCa, issueFromCsr, revoke as revokeCert, crlJson, getChainPem } from './ca.js';
import { dbHealthCheck } from './db.js';
import { getBySerial, listCertificates } from './repos/certRepo.js';
import dcvPublicRoute from "./routes/dcv.public.route.js";
import publicOrdersRoute from "./routes/publicCerts.orders.route.js";
import publicInventoryRoute from "./routes/publicCerts.inventory.route.js";

const log = createLogger('pki');
const app = Fastify({ loggerInstance: log });

const PORT = Number(process.env.PORT || 4010);
const SERVICE_KEY = process.env.SERVICE_KEY || 'dev-service-key';

// ────────────────────────────────────────────────────────────────────────────────
// Health & public endpoints
// ────────────────────────────────────────────────────────────────────────────────
app.get('/v1/health', async () => {
  const db = await dbHealthCheck();
  return { ok: true, db };
});

// Public CRL endpoint (JSON view for now)
app.get('/v1/crl.json', async () => crlJson());

// Optional: simple PEM bundle of the chain (helpful for tests)
app.get('/v1/chain.pem', async (_req, reply) => {
  reply.header('content-type', 'application/x-pem-file');
  return reply.send(getChainPem());
});

// ────────────────────────────────────────────────────────────────────────────────
// S2S guard for write endpoints under /v1/certificates/* that mutate state
// ────────────────────────────────────────────────────────────────────────────────
app.addHook('onRequest', async (req) => {
  const p = (req.routerPath || req.url || '');
  const s2sProtected =
    p === '/v1/certificates/issue' ||
    p === '/v1/certificates/revoke' ||
    p === '/v1/certificates/bulk/revoke' ||
    p === '/v1/certificates/bulk/issue';
  if (s2sProtected) {
    assertS2S(req, SERVICE_KEY);
  }
});

// ────────────────────────────────────────────────────────────────────────────────
// IAM guards for read endpoints
// ────────────────────────────────────────────────────────────────────────────────
const requireOrgPerms = buildRequireOrgPerms();
const requireCertsRead = requireOrgPerms(['certificate.read']);

// ────────────────────────────────────────────────────────────────────────────────
// Issue from CSR (S2S)
// ────────────────────────────────────────────────────────────────────────────────
const IssueBody = z.object({
  orgId: z.string().min(1),
  deviceId: z.string().min(1),
  csrPem: z.string().min(1),
});

app.post('/v1/certificates/issue', async (req, reply) => {
  const { orgId, deviceId, csrPem } = IssueBody.parse(req.body);
  try {
    const ca = await loadOrCreateCa(); // in-memory/dev CA bootstrap
    const res = await issueFromCsr(ca, { orgId, deviceId, csrPem });
    return reply.send(res);
  } catch (e: any) {
    if (e?.code === 'VALIDATION_ERROR') throw errors.validation(e.message);
    log.error(e, 'issue failed');
    throw errors.provider('issue failed');
  }
});

// Revoke single (S2S)
const RevokeBody = z.object({
  serial: z.string().min(1),
  reason: z.string().optional(),
});

app.post('/v1/certificates/revoke', async (req, reply) => {
  const { serial, reason } = RevokeBody.parse(req.body);
  try {
    const ca = await loadOrCreateCa();
    await revokeCert(ca, serial, reason || 'unspecified');
    return reply.send({ ok: true });
  } catch (e: any) {
    log.error(e, 'revoke failed');
    throw errors.provider('revoke failed');
  }
});

// ────────────────────────────────────────────────────────────────────────────────
// Bulk revoke (S2S)
// ────────────────────────────────────────────────────────────────────────────────
const BulkRevokeBody = z.object({
  serials: z.array(z.string().min(1)).min(1),
  reason: z.string().optional(),
});

app.post('/v1/certificates/bulk/revoke', async (req, reply) => {
  const { serials, reason } = BulkRevokeBody.parse(req.body);
  const ca = await loadOrCreateCa();
  const results = [];
  for (const s of serials) {
    try {
      await revokeCert(ca, s, reason || 'unspecified');
      results.push({ serial: s, status: 'REVOKED' });
    } catch (e: any) {
      results.push({ serial: s, status: 'ERROR', message: e?.message || 'revoke failed' });
    }
  }
  return reply.send({ results, ok: true });
});

// (Optional) Bulk issue (S2S) – useful for automation/orchestration outside registrar
const BulkIssueBody = z.object({
  items: z.array(
    z.object({
      orgId: z.string().min(1),
      deviceId: z.string().min(1),
      csrPem: z.string().min(1),
    })
  ).min(1),
});

app.post('/v1/certificates/bulk/issue', async (req, reply) => {
  const { items } = BulkIssueBody.parse(req.body);
  const ca = await loadOrCreateCa();
  const results: Array<{ orgId: string; deviceId: string; status: string; serial?: string; notAfter?: string; message?: string }> = [];

  for (const it of items) {
    try {
      const res = await issueFromCsr(ca, it);
      results.push({
        orgId: it.orgId,
        deviceId: it.deviceId,
        status: 'ISSUED',
        serial: res.meta.serial,
        notAfter: res.meta.notAfter,
      });
    } catch (e: any) {
      const msg = (e?.code === 'VALIDATION_ERROR') ? e.message : (e?.message || 'issue failed');
      results.push({ orgId: it.orgId, deviceId: it.deviceId, status: 'ERROR', message: msg });
    }
  }
  return reply.send({ results, ok: true });
});

// ────────────────────────────────────────────────────────────────────────────────
/** List certificates (user-facing; IAM) */
const ListQuery = z.object({
  orgId: z.string().min(1),
  deviceId: z.string().optional(),
  includeRevoked: z.coerce.boolean().optional(), // default false
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

app.get(
  '/v1/certificates',
  // { preHandler: [requireCertsRead] },
  async (req, reply) => {
    const q = ListQuery.parse(req.query || {});
    const rows = await listCertificates({
      orgId: q.orgId,
      deviceId: q.deviceId,
      includeRevoked: q.includeRevoked ?? false,
      limit: q.limit ?? 100,
      offset: q.offset ?? 0,
    });
    return reply.send({ certificates: rows });
  }
);

/** Get certificate by serial (user-facing; IAM).
 * Require orgId in query so the IAM guard can resolve org → perms.
 */
const GetParams = z.object({ serial: z.string().min(1) });
const GetQuery = z.object({ orgId: z.string().min(1) });

app.get(
  '/v1/certificates/:serial',
  // { preHandler: [requireCertsRead] },
  async (req, reply) => {
    const { serial } = GetParams.parse(req.params || {});
    const { orgId } = GetQuery.parse(req.query || {});
    const row = await getBySerial(serial);
    if (!row) throw errors.notFound('certificate not found');
    if (row.org_id !== orgId) return reply.code(403).send({ code: 'FORBIDDEN', message: 'org mismatch' });
    return reply.send({ certificate: row });
  }
);

app.register(dcvPublicRoute)
app.register(publicOrdersRoute);
app.register(publicInventoryRoute);

// ────────────────────────────────────────────────────────────────────────────────
app.listen({ port: PORT, host: '0.0.0.0' })
  .then(() => {
    app.log.info({ port: PORT }, 'PKI service up');
  })
  .catch((err) => { log.error(err); process.exit(1); });