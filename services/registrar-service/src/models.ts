export type Voucher = {
  pledgeId: string;     // device serial / IDevID-derived ID
  orgId: string;        // derived owner org
  nonce: string;        // anti-replay
  expiresAt: string;    // ISO timestamp
  masaSignature: string;// stub signature marker
};

export type Session = {
  sessionId: string;
  voucher: Voucher;
  state: "VOUCHER_ISSUED" | "ENROLLED";
  createdAt: string;
  updatedAt: string;
};

export type DeviceRecord = {
  deviceId: string; // equals pledgeId for PoC
  orgId: string;
  status: "PENDING" | "VOUCHER_VERIFIED" | "ENROLLED" | "ACTIVE" | "REVOKED";
  lastEvent: string;
  certSerial?: string;
};