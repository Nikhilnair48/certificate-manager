import 'dotenv/config';
import Fastify from "fastify";
import form from "@fastify/formbody";
import { createLogger, errors, newId } from "@app/common-lib";
import axios from "axios";

const log = createLogger("notification");
const app = Fastify({ logger: log });
app.register(form);

// Simple service-key auth for internal calls
app.addHook("onRequest", async (req, reply) => {
  if (req.routerPath?.startsWith("/v1") && !["/v1/health"].includes(req.routerPath)) {
    const key = req.headers["x-service-key"];
    if (!process.env.SERVICE_KEY || key !== process.env.SERVICE_KEY) {
      throw errors.forbidden("invalid service key");
    }
  }
});

type SmsReq = { to: string; templateId: string; params?: Record<string,string> };
type EmailTplReq = { to: string; templateId: string; params?: Record<string,string> };
type EmailRawReq = { to: string; subject: string; html?: string; text?: string };

const TEMPLATES: Record<string, any> = {
  tmpl_otp_login: {
    channel: "sms",
    text: (p:{code:string}) => `Your login code is ${p.code}. Do not share it.`,
    dltTemplateId: process.env.SMS_DLT_TEMPLATE_OTP || "DLT_OTP_ID"
  },
  tmpl_org_admin_invite: {
    channel: "email",
    subject: (p:{org:string}) => `You're an admin of ${p.org}`,
    html: (p:{org:string,link:string}) => `<p>You were added as admin to <b>${p.org}</b>.</p><p>Login: <a href="${p.link}">${p.link}</a></p>`
  },
  tmpl_org_user_invite: {
    channel: "email",
    subject: (p:{org:string}) => `You’ve been invited to ${p.org}`,
    html: (p:{org:string,link:string}) => `<p>Welcome to <b>${p.org}</b>.</p><p>Login: <a href="${p.link}">${p.link}</a></p>`
  }
};

// SMS via SMSGatewayHub
async function sendSms(req: SmsReq) {
  const tpl = TEMPLATES[req.templateId];
  if (!tpl || tpl.channel !== "sms") throw errors.validation("unknown sms templateId");
  const text = tpl.text(req.params || ({} as any));
  if (process.env.SMS_MODE === "DEV") {
    return { providerMsgId: `dev_${newId("sms")}` };
  }
  const url = `${process.env.SMSGH_BASE || "https://www.smsgatewayhub.com"}`
    + `/api/mt/SendSMS?APIKey=${encodeURIComponent(process.env.SMSGH_API_KEY||"")}`
    + `&senderid=${encodeURIComponent(process.env.SMSGH_SENDER_ID||"TXTSMS")}`
    + `&channel=2&DCS=0&flashsms=0&number=${encodeURIComponent(req.to)}`
    + `&text=${encodeURIComponent(text)}&route=1`
    + `&EntityId=${encodeURIComponent(process.env.SMS_DLT_ENTITY_ID||"")}`
    + `&dlttemplateid=${encodeURIComponent(tpl.dltTemplateId)}`;
  const r = await axios.get(url).catch(e => { throw errors.provider("SMSGatewayHub error", e.response?.data||e.message); });
  return { providerMsgId: r.data?.JobId || r.data?.MessageId || newId("sms") };
}

// Email via Zoho (DEV: log only; PROD: SMTP/API integration can go here)
async function sendEmail(req: EmailTplReq | EmailRawReq) {
  if ("templateId" in req) {
    const tpl = TEMPLATES[req.templateId];
    if (!tpl || tpl.channel !== "email") throw errors.validation("unknown email templateId");
    const subject = tpl.subject(req.params || ({} as any));
    const html = tpl.html(req.params || ({} as any));
    if (process.env.EMAIL_MODE === "DEV") return { providerMsgId: `dev_${newId("mail")}`, subject, html };
    // TODO: implement Zoho Mail API / SMTP
    return { providerMsgId: newId("mail"), subject, html };
  } else {
    if (process.env.EMAIL_MODE === "DEV") return { providerMsgId: `dev_${newId("mail")}` };
    // TODO: implement raw email via Zoho
    return { providerMsgId: newId("mail") };
  }
}

app.post<{ Body: SmsReq }>("/v1/notifications/sms", async (req, reply) => {
  const outboxId = newId("out");
  const res = await sendSms(req.body);
  return reply.code(202).send({ outboxId, state: "queued", providerMsgId: res.providerMsgId });
});

app.post<{ Body: EmailTplReq|EmailRawReq }>("/v1/notifications/email", async (req, reply) => {
  const outboxId = newId("out");
  const res = await sendEmail(req.body as any);
  return reply.code(202).send({ outboxId, state: "queued", providerMsgId: res.providerMsgId });
});

app.get("/v1/templates", async () => ({ items: Object.entries(TEMPLATES).map(([id, t]) => ({
  id, channel: t.channel, dltTemplateId: t.dltTemplateId||null
}))}));

app.get("/v1/health", async () => ({ ok: true }));

const port = Number(process.env.PORT || 4003);
app.listen({ port, host: "0.0.0.0" }).catch(err => { log.error(err); process.exit(1); });