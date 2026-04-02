import { FastifyInstance } from "fastify";

export default async function route(app: FastifyInstance) {
  app.get("/v1/templates", async () => ({
    items: [
      {
        id: "otp",
        channel: "sms",
        dltTemplateId: process.env.SMS_DLT_TEMPLATE_OTP || null,
        note: "Alias mapped to SMS_DLT_TEMPLATE_OTP",
      },
      { id: "tmpl_otp_email", channel: "email" },
      { id: "otp_login_email", channel: "email" },
      { id: "tmpl_org_admin_invite", channel: "email" },
      { id: "tmpl_org_user_invite", channel: "email" },
    ],
  }));
}