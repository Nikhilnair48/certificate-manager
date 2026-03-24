export async function sendEmailDev(opts: {
  to: string;
  subject?: string;
  templateId?: string;
  html?: string;
  text?: string;
  params: Record<string, string>;
}) {
  // eslint-disable-next-line no-console
  console.log("[DEV EMAIL] to=%s subj=%s templateId=%s data=%o",
    opts.to, opts.subject ?? "-", opts.templateId ?? "-", opts.params);
  return { id: `devmail_${Date.now()}`, provider: "DEV", status: "QUEUED" as const };
}