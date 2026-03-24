import nodemailer from "nodemailer";

/**
 * Uses Zoho SMTP (simple for MVP).
 * smtp.zoho.com, port 587 (TLS) or 465 (SSL).
 */
export async function sendEmailZohoSmtp(opts: {
  to: string;
  subject?: string;
  html?: string;
  text?: string;
  from?: string; // optional override
}) {
  const host = process.env.ZOHO_SMTP_HOST || "smtp.zoho.com";
  const port = Number(process.env.ZOHO_SMTP_PORT || 587);
  const secure = port === 465; // 465 = SSL, 587 = TLS (STARTTLS)
  const user = process.env.ZOHO_SMTP_USER!;
  const pass = process.env.ZOHO_SMTP_PASS!;
  const from = opts.from || process.env.ZOHO_SMTP_FROM || user;

  const transporter = nodemailer.createTransport({
    host, port, secure,
    auth: { user, pass }
  });

  const info = await transporter.sendMail({
    from,
    to: opts.to,
    subject: opts.subject ?? "Notification",
    text: opts.text,
    html: opts.html
  });

  return { id: info.messageId, provider: "ZohoSMTP", status: "QUEUED" as const, raw: info };
}