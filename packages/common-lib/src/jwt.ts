import jwt, { type SignOptions, type Secret } from "jsonwebtoken";
import axios from "axios";

type Claims = { sub: string; org?: string | null; role: "SUPERADMIN" | "ORG_ADMIN" | "ORG_USER"; sid: string };

// Narrow the env strings to the exact type jsonwebtoken expects
const ACCESS_TTL: SignOptions["expiresIn"]  = (process.env.ACCESS_TTL  ?? "15m") as SignOptions["expiresIn"];
const REFRESH_TTL: SignOptions["expiresIn"] = (process.env.REFRESH_TTL ?? "30d") as SignOptions["expiresIn"];

// Type the secrets as Secret
const ACCESS_SECRET: Secret  = (process.env.ACCESS_SECRET  ?? "dev_access");
const REFRESH_SECRET: Secret = (process.env.REFRESH_SECRET ?? "dev_refresh");

export const issueTokens = (claims: Claims) => ({
  accessToken: jwt.sign(claims, ACCESS_SECRET, { expiresIn: ACCESS_TTL }),
  refreshToken: jwt.sign({ sid: claims.sid, sub: claims.sub }, REFRESH_SECRET, { expiresIn: REFRESH_TTL }),
});

export const verifyAccess  = (token: string) =>
  jwt.verify(token, ACCESS_SECRET) as Claims;

export const verifyRefresh = (token: string) =>
  jwt.verify(token, REFRESH_SECRET) as { sid: string; sub: string };

export async function verifyAccessActive(token: string, opts: { identityBase: string, serviceKey: string }) {
  const claims = verifyAccess(token) as any; // throws if bad/expired
  const r = await axios.get(`${opts.identityBase}/v1/_s2s/sessions/${claims.sid}/active`, {
    headers: { "x-service-key": opts.serviceKey }
  });
  if (!r.data?.active) {
    const e: any = new Error("session revoked or expired");
    e.statusCode = 401; e.code = "UNAUTHENTICATED";
    throw e;
  }
  return claims;
}