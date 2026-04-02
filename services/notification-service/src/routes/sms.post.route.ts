import { FastifyInstance } from "fastify";
import { z } from "zod";
import { assertS2S } from "@app/common-lib";
import { sendSmsDev } from "../providers/sms/dev";
import { sendSmsSMSGH } from "../providers/sms/smsgh";
import { render, defaultTemplateFor } from "../providers/templates/index";

const Body = z.object({
  to: z.string().min(6),
  templateId: z.string().optional(),   // may be alias ("otp") or numeric DLT ID
  text: z.string().optional(),         // optional override text (rare in PROD)
  params: z.record(z.string()).default({}),
});

// Map friendly aliases (otp / tmpl_otp_login / otp_login) → env DLT template id
function resolveSmsTemplateId(id?: string) {
  const dlt = process.env.SMS_DLT_TEMPLATE_OTP || "";
  if (!id) return dlt;
  const v = id.toLowerCase();
  if (v === "otp" || v === "tmpl_otp_login" || v === "otp_login") return dlt;
  return id;
}

// Ensure we only pass a numeric DLT ID to the provider
function asNumericDlt(id?: string) {
  return id && /^\d+$/.test(id) ? id : undefined;
}

export default async function route(app: FastifyInstance) {
  app.post("/v1/notifications/sms", async (req, reply) => {
    assertS2S(req);

    const { to, templateId, text, params } = Body.parse(req.body ?? {});
    const mode = (process.env.SMS_MODE || "DEV").toUpperCase();

    // Always render the exact DLT-approved OTP text when no raw text is given.
    // (Do NOT vary punctuation/spacing.)
    const renderedText = (text ?? render(defaultTemplateFor("otp"), params)).trim();

    // Resolve alias → env DLT id, then keep only numeric value for the provider
    const resolved = resolveSmsTemplateId(templateId);
    const dltId = asNumericDlt(resolved);

    if (mode === "PROD") {
      const res = await sendSmsSMSGH({ to, templateId: dltId, text: renderedText, params });
      return reply.code(202).send({ id: res.id, provider: res.provider, status: res.status });
    }

    // DEV mode (console echo)
    const res = await sendSmsDev({ to, templateId: dltId, text: renderedText, params });
    return reply.code(202).send({ id: res.id, provider: res.provider, status: res.status });
  });
}