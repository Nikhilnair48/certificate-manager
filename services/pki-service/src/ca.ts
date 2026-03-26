// Minimal in-memory CA for DEV. Root -> Intermediate -> Device (leaf).
// Replace with a real HSM/Vault in prod.

import { errors } from "@app/common-lib";
// If you don't have types installed, forge will resolve to `any` (OK for dev).
// npm i node-forge  (and optionally: npm i -D @types/node-forge)
import forge from "node-forge";

export type IssueInput = {
  orgId: string;
  deviceId: string;
  csrPem: string;
};

export type IssueResult = {
  certPem: string;
  chainPem: string;
  meta: {
    serial: string;
    notBefore: string;
    notAfter: string;
    issuer: string;
  };
};

type CaContext = {
  rootCert: forge.pki.Certificate;
  rootKey: forge.pki.PrivateKey;
  interCert: forge.pki.Certificate;
  interKey: forge.pki.PrivateKey;
  rootCN: string;
  interCN: string;
  chainPem: string;
  revoked: Set<string>;
};

let STATE: { ca?: CaContext } = {};

// -----------------------------------------------------------------------------
// Bootstrap / load CA (DEV)
// -----------------------------------------------------------------------------
export async function loadOrCreateCa(): Promise<CaContext> {
  if (STATE.ca) return STATE.ca;

  const rootKeys = forge.pki.rsa.generateKeyPair(4096);
  const interKeys = forge.pki.rsa.generateKeyPair(4096);

  const root = forge.pki.createCertificate();
  root.serialNumber = "01";
  root.validity.notBefore = new Date(Date.now() - 60_000);
  root.validity.notAfter = new Date(Date.now() + 10 * 365 * 24 * 3600 * 1000);
  const rootCN = "Paravani Dev Root CA";
  root.setSubject([
    { name: "commonName", value: rootCN },
    { name: "organizationName", value: "Paravani" },
  ]);
  root.setIssuer(root.subject.attributes);
  root.publicKey = rootKeys.publicKey;
  root.setExtensions([
    { name: "basicConstraints", cA: true, pathLenConstraint: 1 },
    { name: "keyUsage", keyCertSign: true, cRLSign: true },
    { name: "subjectKeyIdentifier" },
  ]);
  root.sign(rootKeys.privateKey, forge.md.sha256.create());

  const inter = forge.pki.createCertificate();
  inter.serialNumber = "10";
  inter.validity.notBefore = new Date(Date.now() - 60_000);
  inter.validity.notAfter = new Date(Date.now() + 5 * 365 * 24 * 3600 * 1000);
  const interCN = "Paravani Dev Intermediate CA";
  inter.setSubject([
    { name: "commonName", value: interCN },
    { name: "organizationName", value: "Paravani" },
  ]);
  inter.setIssuer(root.subject.attributes);
  inter.publicKey = interKeys.publicKey;
  inter.setExtensions([
    { name: "basicConstraints", cA: true, pathLenConstraint: 0 },
    { name: "keyUsage", keyCertSign: true, cRLSign: true },
    {
      name: "authorityKeyIdentifier",
      keyIdentifier: true,
      authorityCertIssuer: true,
      serialNumber: root.serialNumber,
    },
    { name: "subjectKeyIdentifier" },
  ]);
  inter.sign(rootKeys.privateKey, forge.md.sha256.create());

  const chainPem = `${forge.pki.certificateToPem(inter)}\n${forge.pki.certificateToPem(root)}`;

  STATE.ca = {
    rootCert: root,
    rootKey: rootKeys.privateKey,
    interCert: inter,
    interKey: interKeys.privateKey,
    rootCN,
    interCN,
    chainPem,
    revoked: new Set<string>(),
  };
  return STATE.ca;
}

// -----------------------------------------------------------------------------
// Issue from CSR (preserves SAN when present)
// -----------------------------------------------------------------------------
export async function issueFromCsr(ca: CaContext, input: IssueInput): Promise<IssueResult> {
  const { orgId, deviceId, csrPem } = input;

  if (!orgId || !deviceId || !csrPem) {
    throw errors.validation("orgId, deviceId, csrPem are required");
  }

  let csr: forge.pki.CertificationRequest;
  try {
    csr = forge.pki.certificationRequestFromPem(csrPem);
  } catch {
    throw errors.validation("invalid CSR PEM");
  }
  if (!csr.verify()) {
    throw errors.validation("CSR signature invalid");
  }

  // Create leaf cert
  const cert = forge.pki.createCertificate();
  cert.publicKey = csr.publicKey;
  cert.serialNumber = randomSerial();
  const now = new Date();
  cert.validity.notBefore = new Date(now.getTime() - 5 * 60 * 1000); // backdate a bit
  cert.validity.notAfter = new Date(now.getTime() + 365 * 24 * 3600 * 1000); // 1 year

  // Subject from CSR (fallback to device/org)
  const subjectAttrs =
    csr.subject?.attributes?.length
      ? csr.subject.attributes
      : [
          { name: "commonName", value: `device:${deviceId}` },
          { name: "organizationName", value: orgId },
        ];
  cert.setSubject(subjectAttrs);

  // Issuer = Intermediate
  cert.setIssuer(ca.interCert.subject.attributes);

  // Copy SAN if present in CSR; add baseline EKUs/usages
  const extReq = csr.getAttribute({ name: "extensionRequest" }) as
    | { extensions?: forge.pki.CertificateExtension[] }
    | undefined;

  const requestedSAN = (extReq?.extensions || []).find((e) => e.name === "subjectAltName");

  const baseExt: forge.pki.CertificateExtension[] = [
    { name: "basicConstraints", cA: false },
    {
      name: "keyUsage",
      digitalSignature: true,
      keyEncipherment: true,
      dataEncipherment: false,
      keyAgreement: true,
    },
    {
      name: "extKeyUsage",
      serverAuth: true,
      clientAuth: true,
    },
    {
      name: "authorityKeyIdentifier",
      keyIdentifier: true,
      authorityCertIssuer: true,
      serialNumber: ca.interCert.serialNumber,
    },
    { name: "subjectKeyIdentifier" },
  ];

  cert.setExtensions(requestedSAN ? [requestedSAN, ...baseExt] : baseExt);

  // Sign with Intermediate
  cert.sign(ca.interKey, forge.md.sha256.create());

  const certPem = forge.pki.certificateToPem(cert);
  const meta = {
    serial: cert.serialNumber,
    notBefore: cert.validity.notBefore.toISOString(),
    notAfter: cert.validity.notAfter.toISOString(),
    issuer: ca.interCN,
  };

  return { certPem, chainPem: ca.chainPem, meta };
}

// -----------------------------------------------------------------------------
// Revoke + CRL (JSON for PoC)
// -----------------------------------------------------------------------------
export async function revoke(ca: CaContext, serial: string, _reason?: string): Promise<void> {
  if (!serial) throw errors.validation("serial required");
  ca.revoked.add(serial);
}

export async function crlJson(): Promise<{ revokedSerials: string[] }> {
  const ca = await loadOrCreateCa();
  return { revokedSerials: Array.from(ca.revoked) };
}

// Optional helper if you want to expose the PEM bundle easily
export async function getChainPem(): Promise<string> {
  const ca = await loadOrCreateCa();
  return ca.chainPem;
}

// -----------------------------------------------------------------------------
// Utils
// -----------------------------------------------------------------------------
function randomSerial(lenBytes = 3): string {
  // short hex (e.g., 5–6 chars) for readability in demos
  const bytes = forge.random.getBytesSync(lenBytes);
  return Buffer.from(bytes, "binary").toString("hex");
}