export type UserStatus = 'ACTIVE' | 'INVITED' | 'DEACTIVATED';

export type User = {
  id: string;
  email: string;
  name?: string | null;
  status: UserStatus;
  orgId?: string | null;
  createdAt: string;
  updatedAt: string;
  deactivatedAt?: string | null;
  metadata?: any;
};

export type UserCreate = {
  email: string;
  phone: string;
  name?: string | null;
  status?: UserStatus;
  orgId?: string | null;
  metadata?: any;
};

export type UserPatch = Partial<Pick<User, 'email'|'name'|'status'|'orgId'|'metadata'>>;
