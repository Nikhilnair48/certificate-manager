import axios from "axios";

/**
 * ZeptoMail REST provider (Zoho).
 * POST {ZEPTO_API_BASE}/v1.1/email
 * Headers:
 *   Authorization: Zoho-enczapikey <key>
 */
export async function sendEmailZepto(opts: {
  to: string;
  subject?: string;
  html?: string;
  text?: string;
  fromAddress?: string;
  fromName?: string;
  bounceAddress?: string;
}) {
  const base = (process.env.ZEPTO_API_BASE || "https://api.zeptomail.in").replace(/\/+$/, "");
  const url = `${base}/v1.1/email`;

  const rawKey = process.env.ZEPTO_API_KEY;
  if (!rawKey) {
    const err: any = new Error("ZEPTO_API_KEY not configured");
    err.statusCode = 500; err.code = "EMAIL_CONFIG";
    throw err;
  }
  // Accept both with/without prefix in env to avoid misconfig
  const apiKey = rawKey.replace(/^Zoho-enczapikey\s+/i, "");

  const fromAddr = opts.fromAddress || process.env.ZEPTO_FROM_ADDRESS || "";
  if (!fromAddr) {
    const err: any = new Error("ZEPTO_FROM_ADDRESS not configured");
    err.statusCode = 500; err.code = "EMAIL_CONFIG";
    throw err;
  }
  const fromName = opts.fromName || process.env.ZEPTO_FROM_NAME || undefined;
  const bounce   = opts.bounceAddress || process.env.ZEPTO_BOUNCE_ADDRESS || undefined;

  const payload: any = {
    from: { address: fromAddr, ...(fromName ? { name: fromName } : {}) },
    to: [{ email_address: { address: opts.to } }],
    subject: opts.subject || "Notification",
    ...(opts.html ? { htmlbody: opts.html } : {}),
    ...(opts.text ? { textbody: opts.text } : {}),
    ...(bounce ? { bounce_address: bounce } : {}),
  };

  try {
    const { data, status } = await axios.post(url, payload, {
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Zoho-enczapikey ${apiKey}`,
      },
      timeout: 15000,
    });

    if (status >= 200 && status < 300) {
      const id =
        data?.request_id ||
        data?.data?.message_ids?.[0]?.message_id ||
        data?.messageID ||
        `zepto_${Date.now()}`;

      return { id, provider: "ZeptoMail" as const, status: "QUEUED" as const, raw: data };
    }

    const err: any = new Error("ZeptoMail non-2xx");
    err.statusCode = 502; err.code = "EMAIL_PROVIDER_ERROR"; err.details = { status, data };
    throw err;
  } catch (e: any) {
    const status = e?.response?.status ?? 502;
    const details = e?.response?.data ?? e?.message ?? "provider error";
    const err: any = new Error("ZeptoMail error");
    err.statusCode = status >= 400 && status < 600 ? status : 502;
    err.code = "EMAIL_PROVIDER_ERROR";
    err.details = details;
    throw err;
  }
}