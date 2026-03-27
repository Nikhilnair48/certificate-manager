import fs from "fs";

const sessions = new Map<string, import("./models").Session>();
const devices  = new Map<string, import("./models").DeviceRecord>();
const inventory = new Map<string, string>(); // pledgeId -> orgId

export function loadInventoryFromFile(path?: string) {
  if (!path) return;
  try {
    const raw = fs.readFileSync(path, "utf-8");
    const data = JSON.parse(raw) as Array<{ pledgeId: string; orgId: string }>;
    data.forEach(r => inventory.set(r.pledgeId, r.orgId));
  } catch (e) {
    // swallow for dev; caller logs
  }
}

export function orgForPledge(pledgeId: string): string {
  return inventory.get(pledgeId) ?? "org_demo";
}

export function putSession(s: import("./models").Session) {
  sessions.set(s.sessionId, s);
}

export function getSession(id: string) {
  return sessions.get(id);
}

export function upsertDevice(d: import("./models").DeviceRecord) {
  const prev = devices.get(d.deviceId);
  if (prev) {
    const merged = { ...prev, ...d, lastEvent: d.lastEvent };
    devices.set(d.deviceId, merged);
    return merged;
  }
  devices.set(d.deviceId, d);
  return d;
}

export function getDevice(id: string) {
  return devices.get(id);
}