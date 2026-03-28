export type Session = {
  sid: string;
  userId: string;
  organizationId?: string | null;
  role: "SUPERADMIN" | "ORG_ADMIN" | "ORG_USER";
  refreshToken: string;
  expiresAt: string;         // ISO
  revoked: boolean;
  ip?: string | null;
  userAgent?: string | null;
  createdAt: string;
  updatedAt: string;
};