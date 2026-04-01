import 'dotenv/config';
import Fastify from "fastify";
import axios from "axios";
import { createLogger, errors } from "@app/common-lib";
import { z } from "zod";

import jwtAuth from "./plugins/jwt.js";

const log = createLogger("gateway");
const app = Fastify({ loggerInstance: log });

// internal service URLs
const ID_URL = process.env.IDENTITY_URL || "http://localhost:4000";
const USR_URL = process.env.USER_URL || "http://localhost:4001";
const ORG_URL = process.env.ORG_URL || "http://localhost:4002";
const NOTIFY_URL = process.env.NOTIFY_URL || "http://localhost:4003";
const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";

// proxy helper
const svc = (base:string) => axios.create({ baseURL: base, headers: { "x-service-key": SERVICE_KEY }});

// /login — both stages
app.post("/login", async (req, reply) => {
  const body = req.body as any;
  if (body.stage === "request") {
    const payload = z.object({ stage: z.literal("request"), phone: z.string(), organizationId: z.string() }).parse(body);
    const { data } = await axios.post(`${ID_URL}/v1/auth/login/request`, { phone: payload.phone, organizationId: payload.organizationId });
    return reply.send(data);
  } else if (body.stage === "verify") {
    const payload = z.object({ stage: z.literal("verify"), loginId: z.string(), otp: z.string() }).parse(body);
    const { data } = await axios.post(`${ID_URL}/v1/auth/login/verify`, { loginId: payload.loginId, otp: payload.otp });
    return reply.send(data);
  }
  throw errors.validation("stage must be 'request' or 'verify'");
});

// create organization
app.post("/organization", async (req, reply) => {
  const { name, tier } = z.object({ name: z.string(), tier: z.string().default("basic") }).parse(req.body);
  const { data } = await axios.post(`${ORG_URL}/v1/organizations`, { name, tier });
  return reply.code(201).send(data);
});

// create/promote admin in org
app.post("/admin", async (req, reply) => {
  const b = z.object({ organizationId: z.string(), email: z.string().email().optional(), phone: z.string().optional(), userId: z.string().optional() }).parse(req.body);
  let userId = b.userId;
  if (!userId) {
    const { data: u } = await axios.post(`${USR_URL}/v1/users`, { email: b.email, phone: b.phone });
    userId = u.id;
  }
  const { data: mem } = await axios.post(`${ORG_URL}/v1/organizations/${b.organizationId}/memberships`, { userId, role: "ORG_ADMIN" });
  await svc(NOTIFY_URL).post("/v1/notifications/email", { to: b.email, templateId: "tmpl_org_admin_invite", params: { org: b.organizationId, link: "https://login.example.com" } });
  return reply.code(201).send(mem);
});

// create user in org
app.post("/user", async (req, reply) => {
  const b = z.object({ organizationId: z.string(), email: z.string().email().optional(), phone: z.string().optional() }).parse(req.body);
  const { data: u } = await axios.post(`${USR_URL}/v1/users`, { email: b.email, phone: b.phone });
  const { data: mem } = await axios.post(`${ORG_URL}/v1/organizations/${b.organizationId}/memberships`, { userId: u.id, role: "ORG_USER" });
  if (b.email) await svc(NOTIFY_URL).post("/v1/notifications/email", { to: b.email, templateId: "tmpl_org_user_invite", params: { org: b.organizationId, link: "https://login.example.com" } });
  return reply.code(201).send(mem);
});

app.post("/forgot-password", async (req, reply) => {
  const { email } = z.object({ email: z.string().email() }).parse(req.body);
  const { data } = await axios.post(`${ID_URL}/v1/auth/forgot-password`, { email });
  return reply.send(data);
});

app.get("/health", async () => ({ ok: true }));

app.register(jwtAuth, {
  publicPaths: ["/health", "/login", "/forgot-password"]
});

function s2sWithUser(base: string, req: any) {
  const headers: any = { "x-service-key": SERVICE_KEY };
  if (req.user) {
    headers["x-rq-user"] = JSON.stringify(req.user); // future-proof
    headers["x-user-id"] = req.user.sub;             // backward-compat
    if (req.user.org) headers["x-org-id"] = req.user.org;
    if (req.user.role) headers["x-role"] = req.user.role;
  }
  return axios.create({ baseURL: base, headers });
}

const port = Number(process.env.PORT || 4004);
app.listen({ port, host: "0.0.0.0" }).catch(e => { log.error(e); process.exit(1); });