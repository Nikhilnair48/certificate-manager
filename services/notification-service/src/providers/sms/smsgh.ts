import axios from "axios";
import { render, defaultTemplateFor } from "../templates";

/**
 * SMSGatewayHub HTTP API (DLT-compliant)
 * Uses the GET + querystring style that worked for your account:
 *   /api/mt/SendSMS?APIKey=...&senderid=...&channel=2&route=1&number=...&text=...
 *   &EntityId=<DLT Entity ID>&dlttemplateid=<DLT Template ID>
 */
export async function sendSmsSMSGH(opts: {
  to: string;
  templateId?: string;      // MAY be a numeric DLT ID; aliases like "otp" are ignored here
  text?: string;            // final rendered text to match DLT template
  params: Record<string, string>;
}) {
  const APIKey   = process.env.SMSGH_API_KEY!;
  const senderid = process.env.SMSGH_SENDER_ID!;
  const EntityId = process.env.SMS_DLT_ENTITY_ID || "";
  const envTplId = process.env.SMS_DLT_TEMPLATE_OTP || "";

  // Only treat templateId as DLT id if it is numeric; otherwise fall back to env
  const tplFromReq = (opts.templateId && /^\d+$/.test(opts.templateId)) ? opts.templateId : "";
  const dlttemplateid = tplFromReq || envTplId;

  // Build body: if caller didn't provide, render the DLT-approved OTP text
  const text = (opts.text ?? render(defaultTemplateFor("otp"), opts.params)).trim();

  // Provider expects digits only; strip anything non-digit
  const number = opts.to.replace(/\D/g, "");

  // Stick to the GET+query style this account is approved for
  const base = (process.env.SMSGH_BASE || "https://www.smsgatewayhub.com").replace(/\/+$/, "");
  const url =
    `${base}/api/mt/SendSMS` +
    `?APIKey=${encodeURIComponent(APIKey)}` +
    `&senderid=${encodeURIComponent(senderid)}` +
    `&channel=2&DCS=0&flashsms=0` +
    `&route=1` +
    `&number=${encodeURIComponent(number)}` +
    `&text=${encodeURIComponent(text)}` +
    (EntityId ? `&EntityId=${encodeURIComponent(EntityId)}` : "") +
    (dlttemplateid ? `&dlttemplateid=${encodeURIComponent(dlttemplateid)}` : "");

  try {
    const { data, status } = await axios.get(url, { timeout: 30_000 });

    if (status >= 200 && status < 300) {
      // SMSGH responses typically include JobId or MessageId
      const id = data?.JobId || data?.MessageId || `smsgh_${Date.now()}`;
      // Light debug (no secrets)
      // eslint-disable-next-line no-console
      console.log("[SMSGH] sent status=%s number=****%s dlt=%s resp=%o",
        status, number.slice(-4), dlttemplateid || "-", (data && data.Status) ? { Status: data.Status } : {});
      return { id, provider: "SMSGatewayHub" as const, status: "QUEUED" as const, raw: data };
    }

    const err: any = new Error("sms provider error (non-2xx)");
    err.statusCode = 502;
    err.code = "SMS_PROVIDER_ERROR";
    err.details = { status, data };
    throw err;
  } catch (e: any) {
    const err: any = new Error("SMSGatewayHub error");
    err.statusCode = e?.response?.status || 502;
    err.code = "SMS_PROVIDER_ERROR";
    err.details = e?.response?.data || e?.message || "provider error";
    throw err;
  }
}