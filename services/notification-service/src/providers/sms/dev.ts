import { render, defaultTemplateFor } from "../../templates";

export async function sendSmsDev(opts: {
  to: string;
  templateId?: string;
  text?: string;
  params: Record<string, string>;
}) {
  const body = opts.text ?? render(defaultTemplateFor(opts.templateId ?? "otp"), opts.params);
  // DEV: just log
  // eslint-disable-next-line no-console
  console.log("[DEV SMS] to=%s templateId=%s body=%s", opts.to, opts.templateId ?? "-", body);
  return { id: `devsms_${Date.now()}`, provider: "DEV", status: "QUEUED" as const };
}