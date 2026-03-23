import 'dotenv/config';
import Fastify from "fastify";
import { createLogger, errors, newId } from "@app/common-lib";
import { z } from "zod";

const log = createLogger("organization");
const app = Fastify({ logger: log });

// in-memory stores
type Org = { id: string; name: string; tier: string; status: "ACTIVE"|"SUSPENDED"; createdAt: string; updatedAt: string };
type Mem = { id: string; organizationId: string; userId: string; role: "ORG_ADMIN"|"ORG_USER"; status: "ACTIVE"|"INACTIVE"; createdAt: string };

const orgs = new Map<string, Org>();
const mems = new Map<string, Mem>();
const orgByName = new Set<string>();

const OrgCreate = z.object({ name: z.string().min(2), tier: z.string().default("basic") });
app.post("/v1/organizations", async (req, reply) => {
  const body = OrgCreate.parse(req.body);
  if (orgByName.has(body.name)) throw errors.conflict("org name exists");
  const id = newId("org"); const now = new Date().toISOString();
  const org: Org = { id, name: body.name, tier: body.tier, status: "ACTIVE", createdAt: now, updatedAt: now };
  orgs.set(id, org); orgByName.add(body.name);
  return reply.code(201).send(org);
});

app.get("/v1/organizations/:id", async (req, reply) => {
  const id = (req.params as any).id; const o = orgs.get(id); if (!o) throw errors.notFound();
  return reply.send(o);
});

app.get("/v1/organizations", async (req, reply) => {
  const { tier, status } = req.query as any;
  const items = Array.from(orgs.values()).filter(o => (!tier || o.tier===tier) && (!status || o.status===status));
  return reply.send({ items, nextCursor: null });
});

const MemCreate = z.object({ userId: z.string(), role: z.enum(["ORG_ADMIN","ORG_USER"]) });
app.post("/v1/organizations/:id/memberships", async (req, reply) => {
  const orgId = (req.params as any).id; const org = orgs.get(orgId); if (!org) throw errors.notFound("org not found");
  const { userId, role } = MemCreate.parse(req.body);
  const exists = Array.from(mems.values()).find(m => m.organizationId===orgId && m.userId===userId && m.status==="ACTIVE");
  if (exists) throw errors.conflict("already a member");
  const id = newId("mem"); const createdAt = new Date().toISOString();
  const mem: Mem = { id, organizationId: orgId, userId, role, status: "ACTIVE", createdAt };
  mems.set(id, mem);
  return reply.code(201).send(mem);
});

const port = Number(process.env.PORT || 4002);
app.listen({ port, host: "0.0.0.0" }).catch(e => { log.error(e); process.exit(1); });