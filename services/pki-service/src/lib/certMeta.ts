import crypto from "node:crypto";
import forge from "node-forge";

export function parseCertMeta(certPem: string) {
  const cert = forge.pki.certificateFromPem(certPem);
  const issuerCn = cert.issuer.getField("CN")?.value || "";
  const notBefore = cert.validity.notBefore;
  const notAfter = cert.validity.notAfter;

  const asn1 = forge.pki.certificateToAsn1(cert);
  const derBytes = forge.asn1.toDer(asn1).getBytes();
  const derBuffer = Buffer.from(derBytes, "binary");
  const fingerprintSha256 = crypto.createHash("sha256").update(derBuffer).digest("hex").toUpperCase();

  return { issuerCn, notBefore, notAfter, fingerprintSha256 };
}