// Minimal in-memory CA for DEV. Root -> Intermediate -> Device (leaf).
// Replace with a real HSM/Vault in prod.

import { errors } from "@app/common-lib";
// If you don't have types installed, forge will resolve to `any` (OK for dev).
// npm i node-forge  (and optionally: npm i -D @types/node-forge)
import forge from "node-forge";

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