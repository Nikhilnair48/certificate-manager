import "dotenv/config";
import Fastify from "fastify";
import axios from "axios";
import { z } from "zod";
import { makeAuthGuard, createLogger, errors } from "@app/common-lib";
import cors from "@fastify/cors";
import getDeviceById from "./routes/devices.getById.composed.route";
import identityProxyRoutes from "./routes/identity.proxy";
import userProxyRoutes from "./routes/user.proxy";
import orgProxyRoutes from "./routes/org.proxy";
import iamProxyRoutes from "./routes/iam.proxy";
import pkiProxyRoutes from "./routes/pki.proxy";
import registrarProxyRoutes from "./routes/registrar.proxy";
import notificationProxyRoutes from "./routes/notification.proxy";

const log = createLogger("gateway");
const app = Fastify({ loggerInstance: log });

// app.register(cors, {
//   origin: true, // reflect the request Origin header (works with or without credentials)
//   methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
//   allowedHeaders: [
//     "Content-Type",
//     "Authorization",
//     "x-service-key",
//     "x-user-id",
//     "x-org-id",
//     "x-role",
//     "x-session-id",
//   ],
//   credentials: false, // set to true only if you actually send cookies
//   maxAge: 86400,      // cache preflight for 1 day
// })

app.register(cors, {
  origin: '*', // allow ANY origin => Access-Control-Allow-Origin: *
  methods: ['GET','POST','PUT','PATCH','DELETE','OPTIONS'],
  allowedHeaders: ["*"],
  exposedHeaders: ["*"],
  credentials: false,          // required when using '*'
  preflightContinue: false     // let the plugin handle OPTIONS and end the request
});


// ───────────────────────────────────────────────────────────────────────────────
// Internal service URLs
// ───────────────────────────────────────────────────────────────────────────────
const ID_URL     = process.env.IDENTITY_URL || "http://localhost:4000";
const USR_URL    = process.env.USER_URL     || "http://localhost:4001";
const ORG_URL    = process.env.ORG_URL      || "http://localhost:4002";
const NOTIFY_URL = process.env.NOTIFY_URL   || "http://localhost:4003";
const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";

// Helper: plain S2S axios client
const svc = (base: string) =>
  axios.create({ baseURL: base, headers: { "x-service-key": SERVICE_KEY } });

// Helper: S2S + propagate verified user context (from guard) to downstream
function s2sWithUser(base: string, req: any) {
  const headers: Record<string, string> = { "x-service-key": SERVICE_KEY };
  const u = (req as any).user;
  if (u) {
    headers["x-auth-verified"] = "true";
    headers["x-user-id"] = u.sub;
    if (u.org) headers["x-org-id"] = u.org;
    if (u.role) headers["x-role"] = u.role;
    headers["x-session-id"] = u.sid;
  }
  return axios.create({ baseURL: base, headers });
}

// ───────────────────────────────────────────────────────────────────────────────
// Gateway auth guard (PERMISSIVE now): if Authorization is present → validate
// and check session with identity-service; else just pass through.
// Public endpoints are skipped.
// ───────────────────────────────────────────────────────────────────────────────
app.addHook(
  "onRequest",
  makeAuthGuard({
    identityBase: ID_URL,
    serviceKey: SERVICE_KEY,
    optional: true, // permissive: allow requests without tokens
    propagateHeaders: true, // attach verified identity to req headers (and req.user)
    publicPaths: [/^\/health$/, /^\/login$/, /^\/forgot-password$/],
    cacheTtlMs: 30_000,
  })
);

// ───────────────────────────────────────────────────────────────────────────────
// Routes (unchanged behaviour)
// ───────────────────────────────────────────────────────────────────────────────

// /login — both stages
app.post("/login", async (req, reply) => {
  const body = req.body as any;

  if (body.stage === "request") {
    const payload = z.object({
      stage: z.literal("request"),
      organizationId: z.string(),
      phone: z.string().min(5).optional(),
      email: z.string().email().optional(),
    })
    .refine(b => !!b.phone || !!b.email, { message: "phone or email required" })
    .parse(body);

    const { data } = await axios.post(`${ID_URL}/v1/auth/login/request`, {
      organizationId: payload.organizationId,
      phone: payload.phone,
      email: payload.email,
    });

    return reply.send(data);
  }

  if (body.stage === "verify") {
    const payload = z.object({
      stage: z.literal("verify"),
      loginId: z.string(),
      otp: z.string(),
      channel: z.enum(["sms", "email"]).optional(),
    }).parse(body);

    const { data } = await axios.post(`${ID_URL}/v1/auth/login/verify`, {
      loginId: payload.loginId,
      otp: payload.otp,
      ...(payload.channel ? { channel: payload.channel } : {}),
    });

    return reply.send(data);
  }

  throw errors.validation("stage must be 'request' or 'verify'");
});

// create organization
app.post("/organization", async (req, reply) => {
  const { name, tier } = z
    .object({ name: z.string(), tier: z.string().default("basic") })
    .parse(req.body);

  // org-service expects S2S
  const { data } = await svc(ORG_URL).post(`/v1/organizations`, { name, tier });
  return reply.code(201).send(data);
});

// create/promote admin in org
app.post("/admin", async (req, reply) => {
  const b = z
    .object({
      organizationId: z.string(),
      email: z.string().email().optional(),
      phone: z.string().optional(),
      userId: z.string().optional(),
    })
    .parse(req.body);

  let userId = b.userId;
  if (!userId) {
    const { data: u } = await svc(USR_URL).post(`/v1/users`, {
      email: b.email,
      phone: b.phone,
    });
    userId = u.id;
  }

  // membership write requires S2S (and may read identity if present)
  const { data: mem } = await s2sWithUser(ORG_URL, req).post(
    `/v1/organizations/${b.organizationId}/memberships`,
    { userId, role: "ORG_ADMIN" }
  );

  if (b.email) {
    await svc(NOTIFY_URL).post(`/v1/notifications/email`, {
      to: b.email,
      templateId: "tmpl_org_admin_invite",
      params: { org: b.organizationId, link: "https://login.example.com" },
    });
  }

  return reply.code(201).send(mem);
});

// create user in org
app.post("/user", async (req, reply) => {
  const b = z
    .object({
      organizationId: z.string(),
      email: z.string().email().optional(),
      phone: z.string().optional(),
    })
    .parse(req.body);

  const { data: u } = await svc(USR_URL).post(`/v1/users`, {
    email: b.email,
    phone: b.phone,
  });

  const { data: mem } = await s2sWithUser(ORG_URL, req).post(
    `/v1/organizations/${b.organizationId}/memberships`,
    { userId: u.id, role: "ORG_USER" }
  );

  if (b.email) {
    await svc(NOTIFY_URL).post(`/v1/notifications/email`, {
      to: b.email,
      templateId: "tmpl_org_user_invite",
      params: { org: b.organizationId, link: "https://login.example.com" },
    });
  }

  return reply.code(201).send(mem);
});

app.post("/forgot-password", async (req, reply) => {
  const { email } = z.object({ email: z.string().email() }).parse(req.body);
  const { data } = await axios.post(`${ID_URL}/v1/auth/forgot-password`, { email });
  return reply.send(data);
});

app.get("/health", async () => ({ ok: true, gateway: true }));

app.register(getDeviceById);
app.register(identityProxyRoutes);
app.register(userProxyRoutes);
app.register(orgProxyRoutes);
app.register(iamProxyRoutes);
app.register(pkiProxyRoutes);
app.register(registrarProxyRoutes);
app.register(notificationProxyRoutes);

// ───────────────────────────────────────────────────────────────────────────────
// Boot
// ───────────────────────────────────────────────────────────────────────────────
const port = Number(process.env.PORT || 4004);
app
  .listen({ port, host: "0.0.0.0" })
  .catch((e) => {
    log.error(e);
    process.exit(1);
  });