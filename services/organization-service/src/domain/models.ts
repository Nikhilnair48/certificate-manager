export type OrgStatus = 'ACTIVE' | 'SUSPENDED';
export type Role = 'OWNER' | 'ADMIN' | 'MEMBER';
export type InviteStatus = 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';
export type MemberStatus = 'ACTIVE' | 'DISABLED';
export type LoginFactor = "SMS" | "EMAIL";

export type SecurityPolicy = {
  requireMfaFor?: 'NONE' | 'ADMINS_ONLY' | 'ALL_USERS';
  allowedFactors?: Array<'TOTP' | 'SMS' | 'EMAIL' | 'BACKUP_CODE'>;
  backupCodesRequired?: boolean;
};

export type Organization = {
  id: string;
  name: string;
  tier: string;
  status: OrgStatus;
  securityPolicy?: SecurityPolicy;
  createdAt: string;
  updatedAt: string;
};

export type Membership = {
  id: string;
  orgId: string;
  userId: string;
  role: Role;
  status: MemberStatus;
  loginFactorsRequired: LoginFactor[];
  createdAt: string;
  updatedAt: string;
};

export type Invite = {
  token: string;
  orgId: string;
  email: string;
  role: Role;
  status: InviteStatus;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
};
