export function render(template: string, params: Record<string, string>) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => params[k] ?? "");
}

/** pick a sane default template for OTP if caller passes only templateId */
export function defaultTemplateFor(templateId: string) {
  // You can map ids to text here; fallback:
  return "Your OTP is {{code}}. It expires in 5 minutes.";
}