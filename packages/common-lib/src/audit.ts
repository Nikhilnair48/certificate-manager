import type { Logger } from "pino";

export type AuditEvent =
  | "LOGIN_REQ" | "LOGIN_VERIFY_OK" | "LOGIN_VERIFY_FAIL"
  | "MFA_CHALLENGE" | "MFA_VERIFY_OK" | "MFA_VERIFY_FAIL"
  | "BACKUP_ISSUED" | "BACKUP_CONSUMED";

export function audit(log: Logger, evt: AuditEvent, fields: Record<string, unknown> = {}) {
  // Keep event names stable; add minimal fields to avoid PII leakage
  log.info({ evt, ...fields }, "AUDIT");
}