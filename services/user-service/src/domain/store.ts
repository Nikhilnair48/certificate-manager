import { newId } from '@app/common-lib';
import { User } from './models';

const byId = new Map<string, User>();
const uniquePhone = new Set<string>(); // global uniqueness per your previous code
const uniqueEmail = new Set<string>();

const byOrgEmail = new Map<string, string>(); // orgId|email -> userId
const byOrgPhone = new Map<string, string>(); // orgId|phone -> userId

function kEmail(orgId: string, email: string) { return `${orgId}|${email.toLowerCase()}`; }
function kPhone(orgId: string, phone: string) { return `${orgId}|${phone}`; }

export const UserStore = {
  create(input: { organizationId: string; email?: string; phone?: string }) {
    const { organizationId, email, phone } = input;
    const id = newId('usr'); const now = new Date().toISOString();
    const u: User = { id, organizationId, email, phone, status: 'ACTIVE', createdAt: now, updatedAt: now };
    byId.set(id, u);
    if (email) { uniqueEmail.add(email.toLowerCase()); byOrgEmail.set(kEmail(organizationId, email), id); }
    if (phone) { uniquePhone.add(phone); byOrgPhone.set(kPhone(organizationId, phone), id); }
    return u;
  },

  get(id: string) { return byId.get(id) || null; },

  list(filter?: { phone?: string; email?: string }) {
    const items = Array.from(byId.values()).filter(u =>
      (!filter?.phone || u.phone === filter.phone) &&
      (!filter?.email || (u.email && u.email.toLowerCase() === filter.email.toLowerCase()))
    );
    return { items, nextCursor: null as null };
  },

  patch(id: string, patch: Partial<Pick<User, 'email' | 'status'>>) {
    const u = byId.get(id); if (!u) return null;
    if (patch.email && patch.email !== u.email) {
      const lower = patch.email.toLowerCase();
      if (uniqueEmail.has(lower)) throw Object.assign(new Error('email exists'), { statusCode: 409 });
      if (u.email) uniqueEmail.delete(u.email.toLowerCase());
      uniqueEmail.add(lower);
      // update org-index
      if (u.email) byOrgEmail.delete(kEmail(u.organizationId, u.email));
      byOrgEmail.set(kEmail(u.organizationId, patch.email), u.id);
      u.email = patch.email;
    }
    if (patch.status) u.status = patch.status;
    u.updatedAt = new Date().toISOString();
    return u;
  },

  deactivate(id: string) {
    const u = byId.get(id); if (!u) return null;
    u.status = 'INACTIVE'; u.updatedAt = new Date().toISOString();
    return u;
  },

  findByOrgAndEmail(organizationId: string, email: string) {
    const id = byOrgEmail.get(kEmail(organizationId, email));
    return id ? byId.get(id) || null : null;
  },

  findByOrgAndPhone(organizationId: string, phone: string) {
    const id = byOrgPhone.get(kPhone(organizationId, phone));
    return id ? byId.get(id) || null : null;
  },

  isPhoneTaken(phone: string) { return uniquePhone.has(phone); },
  isEmailTaken(email: string) { return uniqueEmail.has(email.toLowerCase()); },
};