import 'dotenv/config';
import Fastify from "fastify";
import { createLogger, errors, newId } from "@app/common-lib";
import { z } from "zod";

const log = createLogger("user");
const app = Fastify({ logger: log });

// in-memory user store
type User = { id: string; phone?: string; email?: string; status: "ACTIVE"|"INACTIVE"; createdAt: string; updatedAt: string };
const users = new Map<string, User>();
const uniquePhone = new Set<string>();
const uniqueEmail = new Set<string>();

const UserCreate = z.object({ phone: z.string().optional(), email: z.string().email().optional() }).refine(d => !!d.phone || !!d.email, "phone or email required");

app.post("/v1/users", async (req, reply) => {
  const body = UserCreate.parse(req.body);
  if (body.phone && uniquePhone.has(body.phone)) throw errors.conflict("phone exists");
  if (body.email && uniqueEmail.has(body.email)) throw errors.conflict("email exists");
  const id = newId("usr"); const now = new Date().toISOString();
  const user: User = { id, phone: body.phone, email: body.email, status: "ACTIVE", createdAt: now, updatedAt: now };
  users.set(id, user); if (body.phone) uniquePhone.add(body.phone); if (body.email) uniqueEmail.add(body.email);
  return reply.code(201).send(user);
});

const port = Number(process.env.PORT || 4001);
app.listen({ port, host: "0.0.0.0" }).catch(e => { log.error(e); process.exit(1); });