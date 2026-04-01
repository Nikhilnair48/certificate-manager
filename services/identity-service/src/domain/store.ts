import { verifyRefresh } from "@app/common-lib";
import type { Session } from "../models.js";
import { SessionRepo } from "../repos/sessionRepo.js"; // adjust if your folder is 'repo'

export const SessionStore = {
  // index.ts calls this with ISO string for expiresAt and a caller-supplied sid
  async create(input: {
    sid: string;
    userId: string;
    organizationId: string | null;
    role: "SUPERADMIN" | "ORG_ADMIN" | "ORG_USER";
    refreshToken: string;
    expiresAt: string;       // ISO string from index.ts
    ip?: string | null;
    userAgent?: string | null;
  }): Promise<Session> {
    return SessionRepo.create({
      sid: input.sid,
      userId: input.userId,
      organizationId: input.organizationId,
      role: input.role,
      refreshToken: input.refreshToken,
      expiresAt: new Date(input.expiresAt),
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    });
  },

  async getBySid(sid: string) {
    return SessionRepo.getBySid(sid);
  },

  // index.ts → updateSessionRefresh(sid, newRefresh)
  async setRefresh(sid: string, refreshToken: string) {
    const payload = verifyRefresh(refreshToken) as any; // throws if invalid
    const expSec: number = payload?.exp;
    const expiresAt = new Date(expSec * 1000);
    return SessionRepo.rotateRefresh(sid, refreshToken, expiresAt);
  },

  async revoke(sid: string) {
    return SessionRepo.revokeBySid(sid);
  },

  async cleanup(limit = 500) {
    return SessionRepo.cleanup(limit);
  },
};