import { newId } from '@app/common-lib';
import { Invite, LoginOtpChannel, Membership, Organization, SecurityPolicy } from './models';

const orgs = new Map<string, Organization>();
const orgByName = new Set<string>();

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