export type SecurityPolicy = {
  requireMfaFor?: 'NONE' | 'ADMINS_ONLY' | 'ALL_USERS';
  allowedFactors?: Array<'TOTP' | 'SMS' | 'EMAIL' | 'BACKUP_CODE'>;
  backupCodesRequired?: boolean;
};

export type Organization = {
  id: string;
  name: string;
  tier: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
  updatedAt: string;
  securityPolicy?: SecurityPolicy;
};

export type LoginOtpChannel = 'SMS' | 'EMAIL';

export type Membership = {
  id: string;
  organizationId: string;
  userId: string;
  role: 'ORG_ADMIN' | 'ORG_USER';
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
  loginFactorsRequired?: LoginOtpChannel[] | null;
};

export type Invite = {
  id: string;
  organizationId: string;
  email: string;
  role: 'ORG_ADMIN' | 'ORG_USER';
  token: string;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'CANCELLED';
};