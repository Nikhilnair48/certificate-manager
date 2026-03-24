import { newId } from '@app/common-lib';
import { Invite, LoginOtpChannel, Membership, Organization, SecurityPolicy } from './models';

const orgs = new Map<string, Organization>();
const orgByName = new Set<string>();

const memberships = new Map<string, Membership>();             // by membershipId
const membershipsByOrg = new Map<string, Set<string>>();        // orgId -> membershipIds
const membershipByOrgUser = new Map<string, string>();          // key: orgId|userId -> membershipId

const invites = new Map<string, Invite>();

function kOrgUser(orgId: string, userId: string) { return `${orgId}|${userId}`; }

export const OrgStore = {
  create(name: string, tier: string): Organization {
    if (orgByName.has(name)) throw Object.assign(new Error('org name exists'), { statusCode: 409 });
    const id = newId('org'); const now = new Date().toISOString();
    const org: Organization = { id, name, tier, status: 'ACTIVE', createdAt: now, updatedAt: now };
    orgs.set(id, org); orgByName.add(name);
    return org;
  },

  patch(id: string, patch: Partial<Pick<Organization, 'name' | 'tier' | 'status'>> & { securityPolicy?: SecurityPolicy }) {
    const existing = orgs.get(id); if (!existing) return undefined;
    if (patch.name && patch.name !== existing.name) {
      if (orgByName.has(patch.name)) throw Object.assign(new Error('org name exists'), { statusCode: 409 });
      orgByName.delete(existing.name); orgByName.add(patch.name);
    }
    const updated: Organization = {
      ...existing,
      ...patch,
      securityPolicy: patch.securityPolicy ? { ...existing.securityPolicy, ...patch.securityPolicy } : existing.securityPolicy,
      updatedAt: new Date().toISOString(),
    };
    orgs.set(id, updated);
    return updated;
  },

  get(id: string) { return orgs.get(id) || null; },

  list(filter?: { tier?: string; status?: Organization['status'] }) {
    const items = Array.from(orgs.values()).filter(o =>
      (!filter?.tier || o.tier === filter.tier) &&
      (!filter?.status || o.status === filter.status)
    );
    return { items, nextCursor: null as null };
  },
};

export const MembershipStore = {
  add(orgId: string, userId: string, role: Membership['role'], loginFactorsRequired?: LoginOtpChannel[] | null) {
    const existingId = membershipByOrgUser.get(kOrgUser(orgId, userId));
    if (existingId) {
      const existing = memberships.get(existingId)!;
      if (existing.status === 'ACTIVE') throw Object.assign(new Error('already a member'), { statusCode: 409 });
    }
    const id = newId('mem'); const createdAt = new Date().toISOString();
    const m: Membership = { id, organizationId: orgId, userId, role, status: 'ACTIVE', createdAt, loginFactorsRequired: loginFactorsRequired ?? null };
    memberships.set(id, m);
    if (!membershipsByOrg.has(orgId)) membershipsByOrg.set(orgId, new Set());
    membershipsByOrg.get(orgId)!.add(id);
    membershipByOrgUser.set(kOrgUser(orgId, userId), id);
    return m;
  },

  getById(membershipId: string) { return memberships.get(membershipId) || null; },

  list(orgId: string, filter?: { role?: Membership['role']; status?: Membership['status'] }) {
    const ids = membershipsByOrg.get(orgId); if (!ids) return { items: [] as Membership[], nextCursor: null as null };
    const items = Array.from(ids).map(id => memberships.get(id)!).filter(m =>
      (!filter?.role || m.role === filter.role) &&
      (!filter?.status || m.status === filter.status)
    );
    return { items, nextCursor: null as null };
  },

  patch(membershipId: string, patch: Partial<Pick<Membership, 'role' | 'status'>>) {
    const m = memberships.get(membershipId); if (!m) return null;
    if (patch.role) m.role = patch.role;
    if (patch.status) m.status = patch.status;
    return m;
  },

  getByOrgAndUser(orgId: string, userId: string) {
    const id = membershipByOrgUser.get(kOrgUser(orgId, userId));
    return id ? memberships.get(id)! : null;
  },
};

export const InviteStore = {
  create(orgId: string, email: string, role: Membership['role']) {
    const id = newId('inv');
    const token = newId('tok');
    const inv: Invite = { id, organizationId: orgId, email, role, token, status: 'PENDING' };
    invites.set(id, inv);
    return inv;
  },

  accept(token: string, userId: string) {
    const inv = Array.from(invites.values()).find(i => i.token === token && i.status === 'PENDING');
    if (!inv) throw Object.assign(new Error('invite invalid/expired'), { statusCode: 410 });
    const m = MembershipStore.add(inv.organizationId, userId, inv.role);
    inv.status = 'ACCEPTED';
    return m;
  },
};