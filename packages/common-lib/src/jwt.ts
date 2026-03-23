import jwt from "jsonwebtoken";
type Claims = { sub: string; org?: string|null; role: "SUPERADMIN"|"ORG_ADMIN"|"ORG_USER"; sid: string };
const ACCESS_TTL = process.env.ACCESS_TTL || "15m";
const REFRESH_TTL = process.env.REFRESH_TTL || "30d";
const ACCESS_SECRET = process.env.ACCESS_SECRET || "dev_access";
const REFRESH_SECRET = process.env.REFRESH_SECRET || "dev_refresh";
export const issueTokens = (claims: Claims) => ({
  accessToken: jwt.sign(claims, ACCESS_SECRET, { expiresIn: ACCESS_TTL }),
  refreshToken: jwt.sign({ sid: claims.sid, sub: claims.sub }, REFRESH_SECRET, { expiresIn: REFRESH_TTL })
});
export const verifyAccess = (token: string) => jwt.verify(token, ACCESS_SECRET) as Claims;
export const verifyRefresh = (token: string) => jwt.verify(token, REFRESH_SECRET) as { sid: string; sub: string };