export type DeviceDTO = {
  orgId: string;
  deviceId: string;
  firstSeenAt: string;
  lastEnrolledAt?: string | null;
  lastCertSerial?: string | null;
  lastCertNotAfter?: string | null;
  metadata?: Record<string, any>;
};
