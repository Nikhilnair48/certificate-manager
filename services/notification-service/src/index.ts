import 'dotenv/config';
import Fastify from "fastify";
import form from "@fastify/formbody";
import { createLogger, errors, newId } from "@app/common-lib";
import axios from "axios";

const log = createLogger("notification");
const app = Fastify({ loggerInstance: log });
app.register(form);

// --- Service-key auth (v5-safe: use req.url) ---
app.addHook("onRequest", async (req, reply) => {
  const path = (req.url || "/").split("?")[0];
  if (path.startsWith("/v1") && path !== "/v1/health") {
    const key = req.headers["x-service-key"];
    if (!process.env.SERVICE_KEY || key !== process.env.SERVICE_KEY) {
      throw errors.forbidden("invalid service key");
    }
  }
});

type SmsReq = { to: string; templateId: string; params?: Record<string, string> };
type EmailTplReq = { to: string; templateId: string; params?: Record<string, string>; subject?: string };
type EmailRawReq = { to: string; subject: string; html?: string; text?: string };

// --- Templates / aliases ---
const SMS_OTP_TEMPLATE = process.env.SMS_DLT_TEMPLATE_OTP || "DLT_OTP_ID";

const TEMPLATES: Record<string, any> = {
  // SMS OTP (aliases)
  otp: {
    channel: "sms",
    text: (p: { code: string }) => 
      `Dear User, OTP for login into Golden Hour Notification System (Emergency Response Managment System) is ${p.code}. OTP will expire in 10 minutes - Paravani`,
      // `Your login code is ${p.code}. Do not share it.`,
    dltTemplateId: SMS_OTP_TEMPLATE,
  },
  tmpl_otp_login: {
    channel: "sms",
    text: (p: { code: string }) => `Your login code is ${p.code}. Do not share it.`,
    dltTemplateId: SMS_OTP_TEMPLATE,
  },
  otp_login: {
    channel: "sms",
    text: (p: { code: string }) => `Your login code is ${p.code}. Do not share it.`,
    dltTemplateId: SMS_OTP_TEMPLATE,
  },

  // Email invites (unchanged)
  tmpl_org_admin_invite: {
    channel: "email",
    subject: (p: { org: string }) => `You're an admin of ${p.org}`,
    html: (p: { org: string; link: string }) =>
      `<p>You were added as admin to <b>${p.org}</b>.</p><p>Login: <a href="${p.link}">${p.link}</a></p>`,
  },
  tmpl_org_user_invite: {
    channel: "email",
    subject: (p: { org: string }) => `You’ve been invited to ${p.org}`,
    html: (p: { org: string; link: string }) =>
      `<p>Welcome to <b>${p.org}</b>.</p><p>Login: <a href="${p.link}">${p.link}</a></p>`,
  },
};

// --- SMS via SMSGatewayHub ---
async function sendSms(req: SmsReq) {
  const tpl = TEMPLATES[req.templateId];
  if (!tpl || tpl.channel !== "sms") throw errors.validation("unknown sms templateId");

  const text = tpl.text((req.params || {}) as any);

  if ((process.env.SMS_MODE || "DEV").toUpperCase() === "DEV") {
    return { providerMsgId: `dev_${newId("sms")}` };
  }

  const base = process.env.SMSGH_BASE || "https://www.smsgatewayhub.com";
  const url =
    `${base}/api/mt/SendSMS` +
    `?APIKey=${encodeURIComponent(process.env.SMSGH_API_KEY || "")}` +
    `&senderid=${encodeURIComponent(process.env.SMSGH_SENDER_ID || "TXTSMS")}` +
    `&channel=2&DCS=0&flashsms=0` +
    `&number=${encodeURIComponent(req.to)}` +
    `&text=${encodeURIComponent(text)}` +
    `&route=1` +
    `&EntityId=${encodeURIComponent(process.env.SMS_DLT_ENTITY_ID || "")}` +
    `&dlttemplateid=${encodeURIComponent(tpl.dltTemplateId)}`;

  const r = await axios.get(url).catch((e) => {
    throw errors.provider("SMSGatewayHub error", e.response?.data || e.message);
  });

  return { providerMsgId: r.data?.JobId || r.data?.MessageId || newId("sms") };
}

// --- Email (DEV echo; PROD: integrate Zoho later) ---
function renderOtpEmail(params: Record<string, string> | undefined) {
  const code = params?.code ?? "******";
  const subject = "Your OTP";
  const html = `<p>Your one-time code is <b>${code}</b>. Do not share it.</p>`;
  const text = `Your one-time code is ${code}. Do not share it.`;
  return { subject, html, text };
}

async function sendEmail(req: EmailTplReq | EmailRawReq) {
  const mode = (process.env.EMAIL_MODE || "DEV").toUpperCase();

  // If the caller supplied a templateId, try to render known templates.
  if ("templateId" in req) {
    const id = req.templateId;

    // Support email OTP templates/aliases without changing identity-service
    if (id === "otp" || id === "tmpl_otp_email" || id === "otp_login_email") {
      const { subject, html, text } = renderOtpEmail(req.params);
      if (mode === "DEV") {
        log.warn({ to: req.to, subject, html }, "DEV EMAIL ECHO (OTP)");
        return { providerMsgId: `dev_${newId("mail")}`, subject, html };
      }
      // TODO: Implement Zoho API/SMTP
      return { providerMsgId: newId("mail"), subject, html };
    }

    // Otherwise look up in TEMPLATES (invites, etc.)
    const tpl = TEMPLATES[id];
    if (!tpl || tpl.channel !== "email") throw errors.validation("unknown email templateId");

    const subject = tpl.subject((req.params || {}) as any);
    const html = tpl.html((req.params || {}) as any);

    if (mode === "DEV") {
      log.warn({ to: req.to, subject, html }, "DEV EMAIL ECHO (TEMPLATE)");
      return { providerMsgId: `dev_${newId("mail")}`, subject, html };
    }
    // TODO: Implement Zoho API/SMTP
    return { providerMsgId: newId("mail"), subject, html };
  }

  // Raw email path
  const raw = req as EmailRawReq;
  if (mode === "DEV") {
    log.warn({ to: raw.to, subject: raw.subject }, "DEV EMAIL ECHO (RAW)");
    return { providerMsgId: `dev_${newId("mail")}` };
  }
  // TODO: Implement Zoho API/SMTP for raw email
  return { providerMsgId: newId("mail") };
}

// --- Routes ---
app.post<{ Body: SmsReq }>("/v1/notifications/sms", async (req, reply) => {
  const outboxId = newId("out");
  const res = await sendSms(req.body);
  return reply.code(202).send({ outboxId, state: "queued", providerMsgId: res.providerMsgId });
});

app.post<{ Body: EmailTplReq | EmailRawReq }>("/v1/notifications/email", async (req, reply) => {
  const outboxId = newId("out");
  const res = await sendEmail(req.body as any);
  return reply.code(202).send({ outboxId, state: "queued", providerMsgId: res.providerMsgId });
});

app.get("/v1/templates", async () => ({
  items: Object.entries(TEMPLATES).map(([id, t]) => ({
    id,
    channel: t.channel,
    dltTemplateId: t.dltTemplateId || null,
  })),
}));

app.get("/v1/health", async () => ({ ok: true }));

const port = Number(process.env.PORT || 4003);
app.listen({ port, host: "0.0.0.0" }).catch((err) => {
  log.error(err);
  process.exit(1);
});