import "dotenv/config";
import Fastify from "fastify";
import axios from "axios";
import { z } from "zod";
import { authenticator } from "otplib";
import {
  createLogger, errors, newId,
  issueTokens, verifyAccess, verifyRefresh
} from "@app/common-lib";
import { mintMfaToken, verifyMfaToken, MfaTokenPayload } from "@app/common-lib";

import { SessionStore } from "./domain/store";

// ────────────────────────────────────────────────────────────────────────────────
// Setup
// ────────────────────────────────────────────────────────────────────────────────
const log = createLogger("identity");
const app = Fastify({ loggerInstance: log });

const NOTIFY_URL  = process.env.NOTIFY_URL  || "http://localhost:4003";
const USER_URL    = process.env.USER_URL    || "http://localhost:4001";
const ORG_URL     = process.env.ORG_URL     || "http://localhost:4002";
const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";
const OTP_MASTER  = process.env.OTP_MASTER;
const OTP_ECHO    = process.env.OTP_ECHO === "true";
const SESSION_TTL_DAYS = Number(process.env.SESSION_TTL_DAYS || 30);

const s2s = { headers: { "x-service-key": SERVICE_KEY } };
const now = () => Date.now();
const hash = (s: string) => Buffer.from(s).toString("base64"); // DEV placeholder

type Role = "SUPERADMIN" | "ORG_ADMIN" | "ORG_USER";
type Channel = "SMS" | "EMAIL";

// --- helpers to normalize bearer + map JWT errors to 401s ----------------------
function bearer(req: any) {
  const auth = req.headers.authorization;
  if (!auth) throw errors.unauthorized("authorization required");
  return auth.replace(/^Bearer\s+/i, "");
}

function mapJwtErrors(reply: any, e: any, opts?: { refresh?: boolean }) {
  const isExp = e?.name === "TokenExpiredError" || /jwt expired/i.test(e?.message || "");
  if (isExp) {
    return reply.code(401).send({
      code: "UNAUTHENTICATED",
      message: opts?.refresh ? "refresh token expired" : "jwt expired",
    });
  }
  if (e?.name === "JsonWebTokenError") {
    return reply.code(401).send({
      code: "UNAUTHENTICATED",
      message: opts?.refresh ? "invalid refresh token" : "invalid token",
    });
  }
  throw e; // unexpected -> 500
}

// ────────────────────────────────────────────────────────────────────────────────
/** DEV in-memory stores (OTP/MFA state only — sessions are persisted) */
// ────────────────────────────────────────────────────────────────────────────────
type OtpSlot = { codeHash: string; expires: number; attempts: number; locked: boolean };
type LoginSession = {
  orgId: string;
  userId: string;
  role: Role;
  required: Channel[];
  verified: Set<Channel>;
  sms?: OtpSlot;
  email?: OtpSlot;
  // session-level guard for ambiguous verify (when channel not specified)
  attempts: number;
  locked: boolean;
};
const loginStore = new Map<string, LoginSession>();
const totpSecrets = new Map<string, string>();       // userId -> secret
const backupCodes = new Map<string, Set<string>>();  // userId -> hashed codes

// Superadmin bootstrap (password flow kept simple for dev)
const superadmins = new Map<string, { id: string; email: string; password: string }>([
  ["sanjai@x.com", { id: "usr_sa1", email: "sanjai@x.com", password: process.env.SA_SANJAI_PW || "changeme" }],
  ["vimal@x.com",  { id: "usr_sa2", email: "vimal@x.com",  password: process.env.SA_VIMAL_PW  || "changeme" }],
  ["nikhil@x.com", { id: "usr_sa3", email: "nikhil@x.com", password: process.env.SA_NIKHIL_PW || "changeme" }]
]);

// OTP helpers
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
function genOtp() { return String(Math.floor(100000 + Math.random() * 900000)); }
function otpExpired(expires: number) { return now() > expires; }

// Notifications
async function sendOtpSms(to: string, code: string) {
  await axios.post(`${NOTIFY_URL}/v1/notifications/sms`,
    { to, templateId: "otp", params: { code } }, s2s);
}
async function sendOtpEmail(to: string, code: string) {
  await axios.post(`${NOTIFY_URL}/v1/notifications/email`,
    { to, subject: "Your OTP", templateId: "otp", params: { code } }, s2s);
}

// S2S lookups
async function lookupUserIdByContact(orgId: string, phone?: string, email?: string): Promise<string> {
  const { data } = await axios.post(`${USER_URL}/v1/users/lookup`, { organizationId: orgId, phone, email }, s2s);
  if (!data || !data.userId) throw errors.notFound("user not found for org + contact");
  return data.userId as string;
}
async function getMembership(
  orgId: string,
  userId: string
): Promise<{ role: Role; loginFactorsRequired: Channel[] }> {
  try {
    const { data } = await axios.get(
      `${ORG_URL}/v1/_s2s/organizations/${orgId}/memberships/by-user/${userId}`,
      s2s
    );
    return data as { role: Role; loginFactorsRequired: Channel[] };
  } catch (e: any) {
    if (axios.isAxiosError(e) && e.response?.status === 404) {
      throw errors.notFound("membership not found for user in organization");
    }
    throw e;
  }
}

async function getOrgPolicy(orgId: string, userId: string): Promise<{
  securityPolicy?: { requireMfaFor?: "ADMINS_ONLY" | "ALL_USERS", allowedFactors?: Channel[] }
}> {
  const { data } = await axios.get(`${ORG_URL}/v1/organizations/${orgId}`, { headers: { "x-service-key": SERVICE_KEY, "x-user-id": userId } });
  return data;
}
function policyRequiresMfa(role: Role, policy?: { requireMfaFor?: "ADMINS_ONLY" | "ALL_USERS" }) {
  if (!policy?.requireMfaFor) return false;
  if (policy.requireMfaFor === "ALL_USERS") return true;
  if (policy.requireMfaFor === "ADMINS_ONLY") return role === "ORG_ADMIN";
  return false;
}

// ────────────────────────────────────────────────────────────────────────────────
// Session helpers (DB-backed)
// ────────────────────────────────────────────────────────────────────────────────
async function persistSession(params: {
  sid: string;
  sub: string;
  org: string | null;
  role: Role;
  refreshToken: string;
  ttlDays?: number;
  ip?: string | null;
  ua?: string | null;
}) {
  const ttlDays = params.ttlDays ?? SESSION_TTL_DAYS;
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
  await SessionStore.create({
    sid: params.sid,
    userId: params.sub,
    organizationId: params.org,
    role: params.role,
    refreshToken: params.refreshToken,
    expiresAt: expiresAt.toISOString(),
    ip: params.ip ?? null,
    userAgent: params.ua ?? null,
  });
}

async function loadSession(sid: string) {
  return SessionStore.getBySid(sid);
}

async function updateSessionRefresh(sid: string, refresh: string) {
  await SessionStore.setRefresh(sid, refresh);
}

async function revokeSession(sid: string) {
  await SessionStore.revoke(sid);
}

// Optional: background cleanup of expired/revoked sessions
const CLEANUP_MINUTES = Number(process.env.SESSION_CLEANUP_MINUTES || 30);
setInterval(() => {
  SessionStore.cleanup(500).catch((e) => app.log.error({ err: e }, "session cleanup failed"));
}, CLEANUP_MINUTES * 60 * 1000).unref();

// ────────────────────────────────────────────────────────────────────────────────
// Routes
// ────────────────────────────────────────────────────────────────────────────────

// 1) SUPERADMIN password login
const ReqPwd = z.object({ email: z.string().email(), password: z.string().min(3) });
app.post("/v1/auth/login/password", async (req, reply) => {
  const { email, password } = ReqPwd.parse(req.body);
  const sa = superadmins.get(email);
  if (!sa || sa.password !== password) throw errors.forbidden("invalid credentials");

  const sid = newId("sess");
  const { accessToken, refreshToken } = issueTokens({ sub: sa.id, org: null, role: "SUPERADMIN", sid });

  await persistSession({
    sid,
    sub: sa.id,
    org: null,
    role: "SUPERADMIN",
    refreshToken,
    ip: (req.ip || null) as string | null,
    ua: (req.headers["user-agent"] as string | undefined) ?? null,
  });

  return reply.send({ accessToken, refreshToken, user: { id: sa.id }, role: "SUPERADMIN" });
});

// 2) OTP login (request)
const ReqLogin = z.object({
  organizationId: z.string(),
  phone: z.string().optional(),
  email: z.string().email().optional()
}).refine(b => !!b.phone || !!b.email, { message: "phone or email required" });

app.post("/v1/auth/login/request", async (req, reply) => {
  const { organizationId, phone, email } = ReqLogin.parse(req.body);
  const userId = await lookupUserIdByContact(organizationId, phone, email);
  const { role, loginFactorsRequired } = await getMembership(organizationId, userId);

  const { securityPolicy } = await getOrgPolicy(organizationId, userId);
  const allowed = new Set<Channel>(securityPolicy?.allowedFactors ?? ["SMS","EMAIL"]);

  let required: Channel[] =
    Array.isArray(loginFactorsRequired) && loginFactorsRequired.length
      ? (loginFactorsRequired as Channel[])
      : (email && phone ? ["EMAIL","SMS"] : email ? ["EMAIL"] : ["SMS"]);

  // Filter by allowed factors
  required = required.filter(ch => allowed.has(ch));
  if (!required.length) throw errors.validation("no allowed login factors for this user/organization");

  const loginId = newId("otp");
  const session: LoginSession = {
    orgId: organizationId,
    userId,
    role,
    required,
    verified: new Set(),
    attempts: 0,
    locked: false,
  };

  const expires = now() + OTP_TTL_MS;

  if (session.required.includes("SMS")) {
    if (!phone) throw errors.validation("phone required for SMS login");
    const code = genOtp();
    session.sms = { codeHash: hash(code), expires, attempts: 0, locked: false };
    if (OTP_ECHO) app.log.warn({ loginId, phone, otp: code }, "DEV OTP ECHO (SMS)");
    await sendOtpSms(phone, code);
  }

  if (session.required.includes("EMAIL")) {
    if (!email) throw errors.validation("email required for EMAIL login");
    const code = genOtp();
    session.email = { codeHash: hash(code), expires, attempts: 0, locked: false };
    if (OTP_ECHO) app.log.warn({ loginId, email, otp: code }, "DEV OTP ECHO (EMAIL)");
    await sendOtpEmail(email, code);
  }

  loginStore.set(loginId, session);
  return reply.send({
    loginId,
    channels: session.required.map(c => c.toLowerCase()),
    expiresAt: new Date(expires).toISOString()
  });
});

// 3) OTP login (verify)
// Optional channel to disambiguate which factor user is submitting.
// If omitted, we try to match against all pending factors before penalizing.
const ReqVerify = z.object({
  loginId: z.string(),
  otp: z.string().min(4).max(8),
  channel: z.enum(["sms", "email"]).optional(),
});

function allPendingExpired(s: LoginSession): boolean {
  const pending = s.required.filter(ch => !s.verified.has(ch));
  const expired = pending.every(ch => {
    const slot = ch === "SMS" ? s.sms : s.email;
    return !slot || otpExpired(slot.expires);
  });
  return expired;
}

app.post("/v1/auth/login/verify", async (req, reply) => {
  const { loginId, otp, channel } = ReqVerify.parse(req.body);
  const s = loginStore.get(loginId);
  if (!s) throw errors.expired("login expired");
  if (s.locked) throw errors.locked();

  const pending = s.required.filter(ch => !s.verified.has(ch));
  if (!pending.length) {
    // Defensive: already verified
    return reply.send({ loginId, status: "PENDING", remaining: [] });
  }

  // Helper: verify a single channel, returning true if matched
  const checkChannel = (ch: Channel): boolean => {
    const slot = ch === "SMS" ? s.sms : s.email;
    if (!slot) return false;
    if (slot.locked) throw errors.locked();
    if (otpExpired(slot.expires)) return false;
    const ok = OTP_MASTER && otp === OTP_MASTER ? true : slot.codeHash === hash(otp);
    if (ok) {
      s.verified.add(ch);
      return true;
    }
    return false;
  };

  // If a specific channel is provided, validate only that channel
  if (channel) {
    const ch = channel.toUpperCase() as Channel;
    if (!pending.includes(ch)) {
      // Either not required or already verified
      return reply.send({ loginId, status: "PENDING", remaining: pending.map(p => p.toLowerCase()) });
    }
    const slot = ch === "SMS" ? s.sms : s.email;
    if (!slot) throw errors.validation("channel not available");
    if (otpExpired(slot.expires)) {
      if (allPendingExpired(s)) { loginStore.delete(loginId); throw errors.expired("otp expired"); }
      throw errors.expired("otp expired");
    }
    const matched = checkChannel(ch);
    if (!matched) {
      slot.attempts += 1;
      if (slot.attempts >= 5) slot.locked = true;
      throw errors.forbidden("invalid code");
    }
  } else {
    // No channel specified -> try to match against ALL pending channels first
    // only penalize if it matches none of them.
    let matched = false;

    // Avoid penalizing the wrong channel: try both before incrementing
    for (const ch of pending) {
      const slot = ch === "SMS" ? s.sms : s.email;
      if (slot && !otpExpired(slot.expires)) {
        if (checkChannel(ch)) { matched = true; break; }
      }
    }

    if (!matched) {
      // Before penalizing, check expiration across all pending channels
      if (allPendingExpired(s)) { loginStore.delete(loginId); throw errors.expired("otp expired"); }
      // Session-wide penalization (ambiguous input)
      s.attempts += 1;
      if (s.attempts >= 5) s.locked = true;
      throw errors.forbidden("invalid code");
    }
  }

  // If we reach here, something matched (or channel flow succeeded)
  const remaining = s.required.filter(ch => !s.verified.has(ch));
  if (remaining.length > 0) {
    return reply.send({ loginId, status: "PENDING", remaining: remaining.map(r => r.toLowerCase()) });
  }

  // All required factors verified → issue tokens (or MFA if required)
  const { securityPolicy } = await getOrgPolicy(s.orgId, s.userId);
  if (policyRequiresMfa(s.role, securityPolicy)) {
    const token = mintMfaToken({
      sub: s.userId,
      org: s.orgId,
      role: s.role,
      sid: newId("sess"),
      firstFactor: "otp"
    });
    loginStore.delete(loginId);
    return reply.send({ status: "MFA_REQUIRED", mfaToken: token, methodsAvailable: ["totp", "backup_code"] });
  }

  const sid = newId("sess");
  const { accessToken, refreshToken } = issueTokens({ sub: s.userId, org: s.orgId, role: s.role, sid });

  await persistSession({
    sid,
    sub: s.userId,
    org: s.orgId,
    role: s.role,
    refreshToken,
    ip: (req.ip || null) as string | null,
    ua: (req.headers["user-agent"] as string | undefined) ?? null,
  });

  loginStore.delete(loginId);
  return reply.send({ accessToken, refreshToken, user: { id: s.userId }, organization: { id: s.orgId }, role: s.role });
});

// 4) MFA: setup TOTP (first-time)
const ReqMfaSetup = z.object({ mfaToken: z.string() });
app.post("/v1/auth/mfa/setup/totp", async (req, reply) => {
  const { mfaToken } = ReqMfaSetup.parse(req.body);
  const p = verifyMfaToken(mfaToken) as MfaTokenPayload;

  let secret = totpSecrets.get(p.sub);
  if (!secret) {
    secret = authenticator.generateSecret();
    totpSecrets.set(p.sub, secret);
  }
  const label = `PKI-IoT:${p.sub}`;
  const otpauthUrl = authenticator.keyuri(label, "PKI-IoT", secret);
  return reply.send({ otpauthUrl, secret }); // DEV-only
});

// 5) MFA: verify TOTP and issue real tokens
const ReqMfaVerifyTotp = z.object({ mfaToken: z.string(), code: z.string().min(6).max(8) });
app.post("/v1/auth/mfa/verify/totp", async (req, reply) => {
  const { mfaToken, code } = ReqMfaVerifyTotp.parse(req.body);
  const p = verifyMfaToken(mfaToken) as MfaTokenPayload;
  const secret = totpSecrets.get(p.sub);
  if (!secret || !authenticator.check(code, secret)) {
    throw errors.forbidden("invalid totp");
  }

  const sid = newId("sess");
  const { accessToken, refreshToken } = issueTokens({ sub: p.sub, org: p.org ?? null, role: p.role, sid });

  await persistSession({
    sid,
    sub: p.sub,
    org: p.org ?? null,
    role: p.role,
    refreshToken,
    ip: (req.ip || null) as string | null,
    ua: (req.headers["user-agent"] as string | undefined) ?? null,
  });

  return reply.send({ accessToken, refreshToken, user: { id: p.sub }, organization: p.org ? { id: p.org } : null, role: p.role });
});

// 6) MFA: backup codes (issue requires access token)
function genBackupCodes(n = 10) {
  return Array.from({ length: n }, () => Math.random().toString(36).slice(2, 10).toUpperCase());
}

app.post("/v1/auth/mfa/backup-codes/issue", async (req, reply) => {
  let claims: any;
  try { claims = verifyAccess(bearer(req)) as any; }
  catch (e: any) { return mapJwtErrors(reply, e); }

  const codes = genBackupCodes();
  const set = new Set(codes.map(c => hash(c)));
  backupCodes.set(claims.sub, set);
  return reply.send({ codes, count: codes.length });
});

const ReqMfaBackupVerify = z.object({ mfaToken: z.string(), code: z.string().min(6) });
app.post("/v1/auth/mfa/verify/backup-code", async (req, reply) => {
  const { mfaToken, code } = ReqMfaBackupVerify.parse(req.body);
  const p = verifyMfaToken(mfaToken) as MfaTokenPayload;
  const set = backupCodes.get(p.sub);
  if (!set || !set.has(hash(code))) throw errors.forbidden("invalid backup code");
  set.delete(hash(code)); // consume

  const sid = newId("sess");
  const { accessToken, refreshToken } = issueTokens({ sub: p.sub, org: p.org ?? null, role: p.role, sid });

  await persistSession({
    sid,
    sub: p.sub,
    org: p.org ?? null,
    role: p.role,
    refreshToken,
    ip: (req.ip || null) as string | null,
    ua: (req.headers["user-agent"] as string | undefined) ?? null,
  });

  return reply.send({ accessToken, refreshToken, user: { id: p.sub }, organization: p.org ? { id: p.org } : null, role: p.role });
});

// 7) Session lifecycle (DB-backed)
app.post("/v1/auth/refresh", async (req, reply) => {
  const { refreshToken } = (req.body as any) || {};
  if (!refreshToken) throw errors.validation("refreshToken required");

  let payload: any;
  try { payload = verifyRefresh(refreshToken) as any; }
  catch (e: any) { return mapJwtErrors(reply, e, { refresh: true }); }

  const { sid, sub } = payload;
  const s = await loadSession(sid);
  if (!s || s.revoked || new Date(s.expiresAt).getTime() <= Date.now() || s.refreshToken !== refreshToken) {
    throw errors.forbidden("invalid session");
  }

  const { accessToken, refreshToken: newRefresh } = issueTokens({
    sub,
    org: s.organizationId ?? null,
    role: s.role as Role,
    sid,
  });

  await updateSessionRefresh(sid, newRefresh);
  return reply.send({ accessToken, refreshToken: newRefresh });
});

app.post("/v1/auth/logout", async (req, reply) => {
  let claims: any;
  try { claims = verifyAccess(bearer(req)) as any; }
  catch (e: any) { return mapJwtErrors(reply, e); }

  await revokeSession(claims.sid);
  return reply.send({ ok: true });
});

app.get("/v1/auth/me", async (req, reply) => {
  try {
    const claims = verifyAccess(bearer(req)) as any;
    return reply.send({
      user: { id: claims.sub },
      organization: claims.org ? { id: claims.org } : null,
      role: claims.role
    });
  } catch (e: any) {
    return mapJwtErrors(reply, e);
  }
});

// S2S session-introspection (used by API gateway or other services)
app.get("/v1/_s2s/sessions/:sid/active", async (req, reply) => {
  const provided = req.headers["x-service-key"];
  if (!SERVICE_KEY || provided !== SERVICE_KEY) return reply.code(401).send({ code:"UNAUTHORIZED" });
  const { sid } = req.params as { sid: string };
  const s = await loadSession(sid);
  const active = !!(s && !s.revoked && new Date(s.expiresAt).getTime() > Date.now());
  return reply.send({ active });
});

app.get("/v1/health", async () => ({ ok: true }));

// ────────────────────────────────────────────────────────────────────────────────
const port = Number(process.env.PORT || 4000);
app.listen({ port, host: "0.0.0.0" }).catch(e => { log.error(e); process.exit(1); });