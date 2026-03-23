import 'dotenv/config';
import Fastify from "fastify";
import { createLogger, errors, newId, issueTokens, verifyAccess, verifyRefresh } from "@app/common-lib";
import axios from "axios";
import { z } from "zod";

const log = createLogger("identity");
const app = Fastify({ logger: log });

// ---- In-memory stores (swap to Postgres later) ----
const otpStore = new Map<string, {
  phone: string; org: string; codeHash: string; expires: number; attempts: number; locked: boolean
}>();
const sessions = new Map<string, {
  sid: string; sub: string; org?: string|null; role: "SUPERADMIN"|"ORG_ADMIN"|"ORG_USER"; refresh: string; expires: number
}>();

// bootstrap superadmins (email+password kept simple for DEV)
const superadmins = new Map<string, { id: string; email: string; password: string }>([
  ["sanjai@x.com", { id: "usr_sa1", email: "sanjai@x.com", password: process.env.SA_SANJAI_PW || "changeme" }],
  ["vimal@x.com",  { id: "usr_sa2", email: "vimal@x.com",  password: process.env.SA_VIMAL_PW  || "changeme" }],
  ["nikhil@x.com", { id: "usr_sa3", email: "nikhil@x.com", password: process.env.SA_NIKHIL_PW || "changeme" }]
]);

// ---- helpers ----
const NOTIFY_URL = process.env.NOTIFY_URL || "http://localhost:4003";
const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";
const hash = (s: string) => Buffer.from(s).toString("base64"); // placeholder; replace with argon2 later
const now = () => Date.now();

async function sendOtpSms(to: string, code: string) {
  await axios.post(`${NOTIFY_URL}/v1/notifications/sms`, {
    to, templateId: "tmpl_otp_login", params: { code }
  }, { headers: { "x-service-key": SERVICE_KEY }});
}

// ---- routes ----
const ReqLogin = z.object({ phone: z.string().min(5), organizationId: z.string() });

app.post("/v1/auth/login/request", async (req, reply) => {
  const body = ReqLogin.parse(req.body);
  const loginId = newId("otp");
  const code = String(Math.floor(100000 + Math.random() * 900000)); // 6-digit
  otpStore.set(loginId, {
    phone: body.phone,
    org: body.organizationId,
    codeHash: hash(code),
    expires: now() + 5 * 60 * 1000,
    attempts: 0,
    locked: false
  });

  // DEV convenience: echo OTP to logs if enabled
  if (process.env.OTP_ECHO === "true") {
    app.log.warn({ loginId, phone: body.phone, organizationId: body.organizationId, otp: code }, "DEV OTP ECHO");
  }

  await sendOtpSms(body.phone, code);
  return reply.send({
    loginId,
    channel: "sms",
    expiresAt: new Date(now() + 5 * 60 * 1000).toISOString()
  });
});

const ReqVerify = z.object({ loginId: z.string(), otp: z.string().min(4).max(8) });

app.post("/v1/auth/login/verify", async (req, reply) => {
  const { loginId, otp } = ReqVerify.parse(req.body);
  const rec = otpStore.get(loginId);
  if (!rec) throw errors.expired("login expired");
  if (rec.locked) throw errors.locked();
  if (now() > rec.expires) { otpStore.delete(loginId); throw errors.expired(); }

  const isMaster = !!process.env.OTP_MASTER && otp === process.env.OTP_MASTER;
  if (!isMaster && rec.codeHash !== hash(otp)) {
    rec.attempts += 1;
    if (rec.attempts >= 5) rec.locked = true;
    throw errors.forbidden("invalid code");
  }

  otpStore.delete(loginId);
  const sub = `usr_${rec.phone.slice(-4)}`;
  const role: "ORG_ADMIN" = "ORG_ADMIN";
  const sid = newId("sess");
  const { accessToken, refreshToken } = issueTokens({ sub, org: rec.org, role, sid });
  sessions.set(sid, { sid, sub, org: rec.org, role, refresh: refreshToken, expires: now() + 30 * 24 * 3600 * 1000 });
  return reply.send({ accessToken, refreshToken, user: { id: sub }, organization: { id: rec.org }, role });
});


const ReqPwd = z.object({ email: z.string().email(), password: z.string().min(3) });
app.post("/v1/auth/login/password", async (req, reply) => {
  const { email, password } = ReqPwd.parse(req.body);
  const sa = superadmins.get(email);
  if (!sa || sa.password !== password) throw errors.forbidden("invalid credentials");
  const sid = newId("sess");
  const { accessToken, refreshToken } = issueTokens({ sub: sa.id, org: null, role: "SUPERADMIN", sid });
  sessions.set(sid, { sid, sub: sa.id, org: null, role: "SUPERADMIN", refresh: refreshToken, expires: now() + 30 * 24 * 3600 * 1000 });
  return reply.send({ accessToken, refreshToken, user: { id: sa.id }, role: "SUPERADMIN" });
});

app.post("/v1/auth/refresh", async (req, reply) => {
  const { refreshToken } = (req.body as any) || {};
  if (!refreshToken) throw errors.validation("refreshToken required");
  const { sid, sub } = verifyRefresh(refreshToken) as any;
  const s = sessions.get(sid);
  if (!s || s.refresh !== refreshToken) throw errors.forbidden("invalid session");
  const { accessToken, refreshToken: newRefresh } = issueTokens({ sub, org: s.org ?? null, role: s.role, sid });
  s.refresh = newRefresh;
  return reply.send({ accessToken, refreshToken: newRefresh });
});

app.post("/v1/auth/logout", async (req, reply) => {
  const auth = req.headers.authorization; if (!auth) throw errors.unauthorized();
  const token = auth.replace(/^Bearer /i, "");
  const claims = verifyAccess(token) as any;
  sessions.delete(claims.sid);
  return reply.send({ ok: true });
});

app.get("/v1/auth/me", async (req, reply) => {
  const auth = req.headers.authorization; if (!auth) throw errors.unauthorized();
  const token = auth.replace(/^Bearer /i, "");
  const claims = verifyAccess(token) as any;
  return reply.send({ user: { id: claims.sub }, organization: claims.org ? { id: claims.org } : null, role: claims.role });
});

app.get("/v1/health", async () => ({ ok: true }));

const port = Number(process.env.PORT || 4000);
app.listen({ port, host: "0.0.0.0" }).catch(e => { log.error(e); process.exit(1); });
