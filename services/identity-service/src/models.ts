// Domain models for Identity Service

export type OrgRole = "SUPERADMIN" | "ORG_ADMIN" | "ORG_USER";

export type Session = {
  sid: string;
  userId: string;
  organizationId: string | null;
  role: OrgRole;
  refreshToken: string;
  expiresAt: string;                 // ISO string
  ip: string | null;
  userAgent: string | null;
  revoked: boolean;
  createdAt: string;
  updatedAt: string;
};

export type TokenPair = {
  accessToken: string;
  refreshToken: string;
};

export type StartSessionInput = {
  userId: string;
  orgId?: string | null;
  role: OrgRole;
  ip?: string | null;
  userAgent?: string | null;
};

export type RefreshInput = {
  refreshToken: string;
};