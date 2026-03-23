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

const port = Number(process.env.PORT || 4000);
app.listen({ port, host: "0.0.0.0" }).catch(e => { log.error(e); process.exit(1); });
