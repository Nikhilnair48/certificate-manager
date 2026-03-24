import { FastifyInstance } from "fastify";
import { z } from "zod";
import { assertS2S } from "@app/common-lib";
import { sendEmailDev } from "../providers/email/dev";
import { sendEmailZohoSmtp } from "../providers/email/zohoSmtp";
import { render } from "../templates";

const Body = z.object({
  to: z.string().email(),
  subject: z.string().optional(),
  templateId: z.string().optional(),
  html: z.string().optional(),
  text: z.string().optional(),
  params: z.record(z.string()).default({})
}).refine(b => !!b.templateId || !!b.html || !!b.text, {
  message: "Provide templateId or html or text"
});

export default async function route(app: FastifyInstance) {
  app.post("/v1/notifications/email", async (req, reply) => {
    assertS2S(req);
    const { to, subject, templateId, html, text, params } = Body.parse(req.body ?? {});
    const mode = (process.env.EMAIL_MODE || "DEV").toUpperCase();

    const renderedText = text ?? (html ? undefined : render("Your code is {{code}}", params));
    const renderedHtml = html ?? undefined;

    if (mode === "PROD") {
      const res = await sendEmailZohoSmtp({
        to,
        subject: subject ?? "Notification",
        text: renderedText,
        html: renderedHtml
      });
      return reply.code(202).send({ id: res.id, provider: res.provider, status: res.status });
    } else {
      const res = await sendEmailDev({
        to, subject, templateId,
        text: renderedText, html: renderedHtml, params
      });
      return reply.code(202).send({ id: res.id, provider: res.provider, status: res.status });
    }
  });
}