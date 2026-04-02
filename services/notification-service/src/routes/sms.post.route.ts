import { FastifyInstance } from "fastify";
import { z } from "zod";
import { assertS2S } from "@app/common-lib";
import { sendSmsDev } from "../providers/sms/dev";
import { sendSmsSMSGH } from "../providers/sms/smsgh";
import { render, defaultTemplateFor } from "../providers/templates/index";

const Body = z.object({
  to: z.string().min(6),
  templateId: z.string().optional(),
  text: z.string().optional(),
  params: z.record(z.string()).default({}),
});

// Map friendly aliases (otp / tmpl_otp_login / otp_login) to the configured DLT template id
function resolveSmsTemplateId(id?: string) {
  const dlt = process.env.SMS_DLT_TEMPLATE_OTP || "";
  if (!id) return dlt;
  const v = id.toLowerCase();
  if (v === "otp" || v === "tmpl_otp_login" || v === "otp_login") return dlt;
  return id;
}

export default async function route(app: FastifyInstance) {
  app.post("/v1/notifications/sms", async (req, reply) => {
    assertS2S(req);
    const { to, templateId, text, params } = Body.parse(req.body ?? {});
    const mode = (process.env.SMS_MODE || "DEV").toUpperCase();

    const providerTemplateId = resolveSmsTemplateId(templateId);
    const renderedText = text ?? render(defaultTemplateFor(providerTemplateId || "otp"), params);

    if (mode === "PROD") {
      const res = await sendSmsSMSGH({ to, templateId: providerTemplateId, text: renderedText, params });
      return reply.code(202).send({ id: res.id, provider: res.provider, status: res.status });
    } else {
      const res = await sendSmsDev({ to, templateId: providerTemplateId, text: renderedText, params });
      return reply.code(202).send({ id: res.id, provider: res.provider, status: res.status });
    }
  });
}