import { FastifyInstance } from "fastify";
import { z } from "zod";
import { assertS2S } from "@app/common-lib";
import { sendEmailDev } from "../providers/email/dev";
import { sendEmailZepto } from "../providers/email/zepto";
import { render } from "../providers/templates/index";

// OTP helpers
function otpSubject() { return "Your OTP"; }
function otpText(params: Record<string, string>) {
  const code = params?.code ?? "******";
  return `Your one-time code is ${code}. Do not share it. It expires in 5 minutes.`;
}
function otpHtml(params: Record<string, string>) {
  const code = params?.code ?? "******";
  return `<p>Your one-time code is <b>${code}</b>. Do not share it. It expires in 5 minutes.</p>`;
}
function isOtpTemplate(id?: string) {
  if (!id) return false;
  const v = id.toLowerCase();
  return v === "otp" || v === "tmpl_otp_email" || v === "otp_login_email";
}

const Body = z.object({
  to: z.string().email(),
  subject: z.string().optional(),
  templateId: z.string().optional(),
  html: z.string().optional(),
  text: z.string().optional(),
  params: z.record(z.string()).default({}),
}).refine(b => !!b.templateId || !!b.html || !!b.text, {
  message: "Provide templateId or html or text",
});

export default async function route(app: FastifyInstance) {
  app.post("/v1/notifications/email", async (req, reply) => {
    assertS2S(req);
    const { to, subject, templateId, html, text, params } = Body.parse(req.body ?? {});
    const mode = (process.env.EMAIL_MODE || "DEV").toUpperCase();

    // Resolve content
    let finalSubject = subject ?? (isOtpTemplate(templateId) ? otpSubject() : "Notification");
    let finalHtml = html;
    let finalText = text;

    if (!finalHtml && !finalText) {
      if (isOtpTemplate(templateId)) {
        finalSubject = subject ?? otpSubject();
        finalHtml = otpHtml(params);
        finalText = otpText(params);
      } else {
        // ultra-simple template rendering fallback
        finalText = render("Notification: {{code}}", params);
      }
    }

    if (mode === "ZEPTO") {
      const res = await sendEmailZepto({ to, subject: finalSubject, html: finalHtml, text: finalText });
      return reply.code(202).send({ id: res.id, provider: res.provider, status: res.status });
    }

    // DEV (no SMTP path anymore)
    const res = await sendEmailDev({ to, subject: finalSubject, templateId, html: finalHtml, text: finalText, params });
    return reply.code(202).send({ id: res.id, provider: res.provider, status: res.status });
  });
}