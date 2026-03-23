export class HttpError extends Error {
  status: number; code: string; details?: any;
  constructor(status: number, code: string, message: string, details?: any) {
    super(message); this.status = status; this.code = code; this.details = details;
  }
}
export const errors = {
  validation: (msg="validation error", d?:any)=> new HttpError(400,"VALIDATION_ERROR",msg,d),
  unauthorized: (msg="auth required")=> new HttpError(401,"AUTH_REQUIRED",msg),
  forbidden: (msg="forbidden")=> new HttpError(403,"FORBIDDEN",msg),
  notFound: (msg="not found")=> new HttpError(404,"NOT_FOUND",msg),
  conflict: (msg="conflict")=> new HttpError(409,"CONFLICT",msg),
  rateLimited: (msg="rate limited")=> new HttpError(429,"RATE_LIMITED",msg),
  expired: (msg="expired")=> new HttpError(410,"EXPIRED",msg),
  locked: (msg="locked")=> new HttpError(423,"LOCKED",msg),
  provider: (msg="provider error", d?:any)=> new HttpError(502,"PROVIDER_ERROR",msg,d),
};