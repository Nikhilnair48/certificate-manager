export type Permission = { key: string; description?: string | null; };
export type RoleTemplate = {
  id: string;
  name: "SUPERADMIN" | "ORG_ADMIN" | "ORG_USER";
  description?: string | null;
  permissions: string[];
  createdAt: string;
  updatedAt: string;
};
export type OrgRole = {
  id: string; orgId: string; name: string;
  description?: string | null; isSystem: boolean;
  createdAt: string; updatedAt: string;
};
export type EffectivePermissions = { orgId: string; userId: string; permissions: string[]; aclVersion: number; };
export type AssignUsersBody = { userIds: string[]; };