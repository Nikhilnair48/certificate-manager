import jwt, { type Secret, type SignOptions } from "jsonwebtoken";

export type MfaTokenPayload = {
  sub: string;
  org?: string | null;
  role: "SUPERADMIN" | "ORG_ADMIN" | "ORG_USER";
  sid: string;
  firstFactor: "sms" | "email" | "totp";
  state: "mfa_pending";
};

const SECRET: Secret = (process.env.ACCESS_SECRET ?? "dev_access");
const TTL: SignOptions["expiresIn"] =
  (process.env.MFA_TOKEN_TTL ?? "10m") as SignOptions["expiresIn"];

/** Mint short-lived MFA token */
export function mintMfaToken(p: Omit<MfaTokenPayload, "state">) {
  // Keep `sub` only in the payload; DO NOT also set `subject` in options.
  const payload: MfaTokenPayload = { ...p, state: "mfa_pending" };
  return jwt.sign(payload, SECRET, {
    expiresIn: TTL,
    audience: "mfa",
    jwtid: `mfa_${Date.now()}`,
  });
}

/** Verify MFA token and ensure state */
export function verifyMfaToken(token: string): MfaTokenPayload {
  const decoded = jwt.verify(token, SECRET, { audience: "mfa" }) as MfaTokenPayload;
  if (decoded.state !== "mfa_pending") {
    const err: any = new Error("invalid mfa token");
    err.statusCode = 401;
    err.code = "MFA_TOKEN_INVALID";
    throw err;
  }
  return decoded;
}