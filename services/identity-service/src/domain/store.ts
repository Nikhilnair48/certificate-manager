import type { Session } from "../models.js";
import * as repo from "../repos/sessionRepo.js";

export const SessionStore = {
  async create(input: {
    sid: string;
    userId: string;
    organizationId?: string | null;
    role: "SUPERADMIN" | "ORG_ADMIN" | "ORG_USER";
    refreshToken: string;
    expiresAt: string;               // ISO
    ip?: string | null;
    userAgent?: string | null;
  }): Promise<Session> {
    return repo.create(input);
  },

  async getBySid(sid: string): Promise<Session | null> {
    return repo.getBySid(sid);
  },

  async setRefresh(sid: string, refresh: string): Promise<void> {
    await repo.setRefresh(sid, refresh);
  },

  async revoke(sid: string): Promise<void> {
    await repo.revoke(sid);
  },

  async cleanup(limit = 500): Promise<number> {
    return repo.cleanup(limit);
  },
};