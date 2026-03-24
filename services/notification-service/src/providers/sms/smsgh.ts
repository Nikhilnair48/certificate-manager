import axios from "axios";
import { render, defaultTemplateFor } from "../../templates";

/**
 * SMSGatewayHub HTTP API
 * Key params typically include: APIKey, senderid, channel (1|2), route, number, text, peid, templateid.
 * Docs: HTTP API 3.x Guide & KB (parameters). 
 */
export async function sendSmsSMSGH(opts: {
  to: string;
  templateId?: string;
  text?: string;
  params: Record<string, string>;
}) {
  const APIKey = process.env.SMSGH_API_KEY!;
  const senderid = process.env.SMSGH_SENDER_ID!;
  const peid = process.env.SMS_DLT_ENTITY_ID;            // DLT Entity ID (PE ID)
  const templateid = opts.templateId || process.env.SMS_DLT_TEMPLATE_OTP; // DLT Template ID
  const channel = "2"; // 1=Promotional, 2=Transactional (typical for OTP)
  const route = "1";   // route id (confirm with your account)
  const number = opts.to.replace(/^\+/, ""); // provider often expects digits only
  const text = (opts.text ?? render(defaultTemplateFor(templateid ?? "otp"), opts.params)).trim();

  const url = "https://www.smsgatewayhub.com/api/mt/SendSMS"; // REST endpoint

  const payload = {
    APIKey,
    senderid,
    channel,
    route,
    number,
    text,
    ...(peid ? { peid } : {}),
    ...(templateid ? { templateid } : {})
  };

  const { data, status } = await axios.post(url, payload, { timeout: 10_000 });
  if (status >= 200 && status < 300) {
    return { id: data?.JobId ?? `smsgh_${Date.now()}`, provider: "SMSGatewayHub", status: "QUEUED" as const, raw: data };
  }
  const err: any = new Error("sms provider error");
  err.statusCode = 502; err.code = "SMS_PROVIDER_ERROR"; err.details = data;
  throw err;
}