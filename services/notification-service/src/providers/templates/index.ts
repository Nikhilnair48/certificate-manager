export function render(template: string, params: Record<string, string>) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => params[k] ?? "");
}

// Use your exact DLT-approved copy as the default OTP template.
// We keep {{code}} here only so our renderer can swap in the digits.
export function defaultTemplateFor(_templateId?: string) {
  return "Dear User, OTP for login into Golden Hour Notification System (Emergency Response Managment System) is {{code}}. OTP will expire in 10 minutes - Paravani";
}