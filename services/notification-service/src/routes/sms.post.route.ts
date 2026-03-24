import { FastifyInstance } from "fastify";
import { z } from "zod";
import { assertS2S } from "@app/common-lib";
import { sendSmsDev } from "../providers/sms/dev";
import { sendSmsSMSGH } from "../providers/sms/smsgh";
import { render, defaultTemplateFor } from "../templates";

const Body = z.object({
  to: z.string().min(6),
  templateId: z.string().optional(),
  text: z.string().optional(),          // allow raw body for non-DLT dev cases
  params: z.record(z.string()).default({})
});

export default async function route(app: FastifyInstance) {
  app.post("/v1/notifications/sms", async (req, reply) => {
    assertS2S(req);
    const { to, templateId, text, params } = Body.parse(req.body ?? {});
    const mode = (process.env.SMS_MODE || "DEV").toUpperCase();

    // If only templateId+params given, render a text for logs/dev
    const renderedText = text ?? render(defaultTemplateFor(templateId ?? "otp"), params);

    if (mode === "PROD") {
      const res = await sendSmsSMSGH({ to, templateId, text: renderedText, params });
      return reply.code(202).send({ id: res.id, provider: res.provider, status: res.status });
    } else {
      const res = await sendSmsDev({ to, templateId, text: renderedText, params });
      return reply.code(202).send({ id: res.id, provider: res.provider, status: res.status });
    }
  });
}