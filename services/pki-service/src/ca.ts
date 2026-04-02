import forge from 'node-forge';
import { generateKeyPairSync } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { recordIssued, recordRevocation, listRevokedSerials } from './repos/certRepo.js';

type DevCA = {
  rootCertPem: string;
  rootKeyPem: string;
  interCertPem: string;
  interKeyPem: string;
  interCN: string;
  rootCN: string;
};

let _devCA: DevCA | null = null;

const CA_DIR = process.env.CA_DATA_DIR || path.join(process.cwd(), 'data');
console.info('[pki] CA_DIR =', CA_DIR);
const ROOT_CRT = path.join(CA_DIR, 'root.crt');
const ROOT_KEY = path.join(CA_DIR, 'root.key');
const INT_CRT  = path.join(CA_DIR, 'intermediate.crt');
const INT_KEY  = path.join(CA_DIR, 'intermediate.key');

// Read validity from env (days). Default 365.
const VALID_DAYS = Number(process.env.DEVICE_VALID_DAYS || 365);

async function ensureDir(dir: string) { await fs.mkdir(dir, { recursive: true }); }
async function exists(p: string) { try { await fs.access(p); return true; } catch { return false; } }

async function persistCaToDisk(ca: DevCA) {
  await ensureDir(CA_DIR);
  console.log("ROOT_CRT "+ ROOT_CRT);
  console.log("INT_CRT "+ INT_CRT);
  console.log("ROOT_KEY "+ ROOT_KEY);
  console.log("INT_KEY "+ INT_KEY);
  await fs.writeFile(ROOT_CRT, ca.rootCertPem, 'utf8');
  await fs.writeFile(INT_CRT,  ca.interCertPem, 'utf8');
  await fs.writeFile(ROOT_KEY, ca.rootKeyPem,  { encoding: 'utf8', mode: 0o600 });
  await fs.writeFile(INT_KEY,  ca.interKeyPem, { encoding: 'utf8', mode: 0o600 });
}

function validateChainOrThrow(ca: DevCA) {
  const rootCert = forge.pki.certificateFromPem(ca.rootCertPem);
  const interCert = forge.pki.certificateFromPem(ca.interCertPem);

  // 1) Root must be self-signed (basic sanity).
  if (!rootCert.verify(rootCert)) {
    throw new Error('Root certificate failed self-signature verification');
  }

  // 2) Intermediate must chain to the root. Use CA store verifier (robust to DN quirks).
  const store = forge.pki.createCaStore([ca.rootCertPem]);
  try {
    // Verifies that `interCert` was issued by a cert in the store (our root)
    forge.pki.verifyCertificateChain(store, [interCert], (vfd, depth, chain) => {
      // Optional: enforce pathLen and CA flags if you want
      return true; // accept default verification rules
    });
  } catch (e: any) {
    throw new Error(`Intermediate certificate not issued by root: ${e?.message || e}`);
  }
}

async function loadCaFromDisk(): Promise<DevCA | null> {
  const allPresent = await Promise.all([ROOT_CRT, ROOT_KEY, INT_CRT, INT_KEY].map(exists))
    .then(xs => xs.every(Boolean));
  if (!allPresent) return null;

  const [rootCertPem, rootKeyPem, interCertPem, interKeyPem] = await Promise.all([
    fs.readFile(ROOT_CRT, 'utf8'),
    fs.readFile(ROOT_KEY, 'utf8'),
    fs.readFile(INT_CRT,  'utf8'),
    fs.readFile(INT_KEY,  'utf8'),
  ]);

  const rootCN = cnFromCert(rootCertPem) || 'Paravani Dev Root CA';
  const interCN = cnFromCert(interCertPem) || 'Paravani Dev Intermediate CA';

  const loaded: DevCA = { rootCertPem, rootKeyPem, interCertPem, interKeyPem, rootCN, interCN };
  // Throws if invalid / mismatched
  validateChainOrThrow(loaded);
  return loaded;
}

function cnFromCert(pem: string): string | null {
  try {
    const cert = forge.pki.certificateFromPem(pem);
    const cnAttr = cert.subject.getField('CN') || cert.subject.getField('commonName');
    return cnAttr?.value || null;
  } catch {
    return null;
  }
}

export async function loadOrCreateCa(): Promise<DevCA> {
  if (_devCA) return _devCA;

  // Try disk first
  const loaded = await loadCaFromDisk();
  if (loaded) {
    _devCA = loaded;
    return loaded;
  }

  // Generate fresh and persist
  const fresh = makeDevCA();
  validateChainOrThrow(fresh);
  await persistCaToDisk(fresh);
  _devCA = fresh;
  return fresh;
}

export function getChainPem(): string {
  if (!_devCA) throw new Error('CA not initialized yet');
  return `${_devCA.interCertPem}\n${_devCA.rootCertPem}`;
}

export async function crlJson(): Promise<{ revokedSerials: string[] }> {
  const revokedSerials = await listRevokedSerials();
  return { revokedSerials };
}

export async function revoke(_ca: DevCA, serial: string, reason: string) {
  if (!serial) throw new Error('serial required');
  await recordRevocation(serial, reason || 'unspecified');
}

export async function issueFromCsr(ca: DevCA, opts: { orgId: string; deviceId: string; csrPem: string }) {
  const { orgId, deviceId, csrPem } = opts;
  if (!orgId || !deviceId || !csrPem) throw new Error('orgId, deviceId, csrPem are required');

  let csr: forge.pki.CertificationRequest;
  try {
    csr = forge.pki.certificationRequestFromPem(csrPem);
  } catch {
    const err: any = new Error('invalid CSR PEM');
    (err.code as string) = 'VALIDATION_ERROR';
    throw err;
  }
  if (!csr.verify()) {
    const err: any = new Error('CSR signature invalid');
    (err.code as string) = 'VALIDATION_ERROR';
    throw err;
  }

  const rootCert = forge.pki.certificateFromPem(ca.rootCertPem);
  const interCert = forge.pki.certificateFromPem(ca.interCertPem);
  const interKey = forge.pki.privateKeyFromPem(ca.interKeyPem);

  const cert = forge.pki.createCertificate();
  cert.publicKey = csr.publicKey;
  cert.serialNumber = randSerial();

  const now = new Date();
  cert.validity.notBefore = new Date(now.getTime() - 5 * 60 * 1000);
  cert.validity.notAfter  = new Date(now.getTime() + 365 * 24 * 3600 * 1000);

  const subj = csr.subject?.attributes?.length
    ? csr.subject.attributes
    : [
        { name: 'commonName', value: `device:${deviceId}` },
        { name: 'organizationName', value: orgId },
      ];
  cert.setSubject(subj);
  cert.setIssuer(interCert.subject.attributes);

  const extReq = csr.getAttribute({ name: 'extensionRequest' }) as
    | { extensions?: forge.pki.CertificateExtension[] }
    | undefined;

  const baseExt: forge.pki.CertificateExtension[] = [
    { name: 'basicConstraints', cA: false },
    {
      name: 'keyUsage',
      digitalSignature: true,
      keyEncipherment: true,
      dataEncipherment: false,
      keyAgreement: true,
    },
    { name: 'extKeyUsage', serverAuth: true, clientAuth: true },
    {
      name: 'authorityKeyIdentifier',
      keyIdentifier: true,
      authorityCertIssuer: true,
      serialNumber: interCert.serialNumber,
    },
    { name: 'subjectKeyIdentifier' },
  ];

  const reqExt = (extReq?.extensions || []).filter((e) => e.name === 'subjectAltName');
  cert.setExtensions([...reqExt, ...baseExt]);

  cert.sign(interKey, forge.md.sha256.create());

  const certPem = forge.pki.certificateToPem(cert);
  const chainPem = `${forge.pki.certificateToPem(interCert)}\n${forge.pki.certificateToPem(rootCert)}`;

  await recordIssued({
    serial: cert.serialNumber,
    orgId,
    deviceId,
    notBefore: cert.validity.notBefore.toISOString(),
    notAfter: cert.validity.notAfter.toISOString(),
    issuerCn: ca.interCN,
    certPem,
    chainPem,
  });

  return {
    certPem,
    chainPem,
    meta: {
      serial: cert.serialNumber,
      notBefore: cert.validity.notBefore.toISOString(),
      notAfter: cert.validity.notAfter.toISOString(),
      issuer: ca.interCN,
    },
  };
}

function randSerial(): string {
  const bytes = forge.random.getBytesSync(3);
  return Buffer.from(bytes, 'binary').toString('hex');
}

function makeDevCA(): DevCA {
  // Generate RSA keypairs with Node crypto (stable in Node 20/22)
  const rootPair = generateKeyPairSync('rsa', { modulusLength: 4096, publicExponent: 0x10001 });
  const interPair = generateKeyPairSync('rsa', { modulusLength: 4096, publicExponent: 0x10001 });

  // Export to PEM (PKCS#1) and convert to forge keys
  const rootPrivPem  = rootPair.privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
  const rootPubPem   = rootPair.publicKey .export({ type: 'pkcs1', format: 'pem' }).toString();
  const interPrivPem = interPair.privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
  const interPubPem  = interPair.publicKey .export({ type: 'pkcs1', format: 'pem' }).toString();

  const rootKeys = {
    privateKey: forge.pki.privateKeyFromPem(rootPrivPem),
    publicKey:  forge.pki.publicKeyFromPem(rootPubPem),
  };
  const interKeys = {
    privateKey: forge.pki.privateKeyFromPem(interPrivPem),
    publicKey:  forge.pki.publicKeyFromPem(interPubPem),
  };

  // Root CA
  const root = forge.pki.createCertificate();
  root.serialNumber = '01';
  root.validity.notBefore = new Date(Date.now() - 3600_000);
  root.validity.notAfter  = new Date(Date.now() + 10 * 365 * 24 * 3600 * 1000); // 10y
  const rootCN = 'Paravani Dev Root CA';
  root.setSubject([
    { name: 'commonName', value: rootCN },
    { name: 'organizationName', value: 'Paravani' },
  ]);
  root.setIssuer(root.subject.attributes);
  root.publicKey = rootKeys.publicKey;
  root.setExtensions([
    { name: 'basicConstraints', cA: true, pathLenConstraint: 1 },
    { name: 'keyUsage', keyCertSign: true, cRLSign: true },
    { name: 'subjectKeyIdentifier' },
  ]);
  root.sign(rootKeys.privateKey, forge.md.sha256.create());

  // Intermediate CA (signed by Root)
  const inter = forge.pki.createCertificate();
  inter.serialNumber = '10';
  inter.validity.notBefore = new Date(Date.now() - 3600_000);
  inter.validity.notAfter  = new Date(Date.now() + 5 * 365 * 24 * 3600 * 1000); // 5y
  const interCN = 'Paravani Dev Intermediate CA';
  inter.setSubject([
    { name: 'commonName', value: interCN },
    { name: 'organizationName', value: 'Paravani' },
  ]);
  inter.setIssuer(root.subject.attributes);
  inter.publicKey = interKeys.publicKey;
  inter.setExtensions([
    { name: 'basicConstraints', cA: true, pathLenConstraint: 0 },
    { name: 'keyUsage', keyCertSign: true, cRLSign: true },
    {
      name: 'authorityKeyIdentifier',
      keyIdentifier: true,
      authorityCertIssuer: true,
      serialNumber: root.serialNumber,
    },
    { name: 'subjectKeyIdentifier' },
  ]);
  inter.sign(rootKeys.privateKey, forge.md.sha256.create());

  return {
    rootCertPem: forge.pki.certificateToPem(root),
    rootKeyPem:  forge.pki.privateKeyToPem(rootKeys.privateKey),
    interCertPem: forge.pki.certificateToPem(inter),
    interKeyPem:  forge.pki.privateKeyToPem(interKeys.privateKey),
    interCN,
    rootCN,
  };
}