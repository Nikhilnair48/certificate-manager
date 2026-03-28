// Thin facade the routes already depend on. Now backed by Postgres.
import type { User, UserCreate, UserPatch } from "./models.js";
import * as repo from "./repos/userRepo.js";

export const UserStore = {
  async create(email: string, phone: string, name?: string | null, status?: 'ACTIVE'|'INVITED'|'DEACTIVATED', orgId?: string | null): Promise<User> {
    return repo.createUser({ email, phone, name: name ?? null, status: status ?? 'ACTIVE', orgId: orgId ?? null });
  },

  async get(id: string): Promise<User | null> {
    return repo.getUser(id);
  },

  async list(filters: { phone?: string, email?: string, status?: string; orgId?: string } = {}): Promise<User[]> {
    return repo.listUsers(filters);
  },

  async patch(id: string, patch: UserPatch): Promise<User | null> {
    return repo.updateUser(id, patch);
  },

  async deactivate(id: string): Promise<User | null> {
    return repo.deactivateUser(id);
  },

  async lookupByEmails(emails: string[]): Promise<User[]> {
    return repo.lookupByEmails(emails);
  },
};
