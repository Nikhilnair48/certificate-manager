import type { FastifyInstance } from "fastify";
import { z } from "zod";
import forge from "node-forge";
import { assertS2S } from "@app/common-lib";

const Body = z.object({
  orgId: z.string().min(1),
  deviceId: z.string().min(1),
  rsaBits: z.number().int().min(2048).max(4096).default(2048).optional(),
  subject: z.object({
    CN: z.string().optional(),
    O: z.string().optional(),
  }).optional(),
  dnsNames: z.array(z.string().min(1)).optional(),
});

export default async function route(app: FastifyInstance) {
  app.post("/v1/csr/generate", async (req, reply) => {
    // DEV/S2S only: don’t expose private keys to user flows
    const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";
    assertS2S(req, SERVICE_KEY);

    const { orgId, deviceId, rsaBits, subject, dnsNames } = Body.parse(req.body ?? {});
    const bits = rsaBits ?? 2048;

    const keys = forge.pki.rsa.generateKeyPair({ bits, e: 0x10001 });

    const csr = forge.pki.createCertificationRequest();
    csr.publicKey = keys.publicKey;

    const subjAttrs: forge.pki.CertificateField[] = [
      { name: "commonName", value: subject?.CN ?? `device:${deviceId}` },
      { name: "organizationName", value: subject?.O ?? orgId },
    ];
    csr.setSubject(subjAttrs);

    const extensions: forge.pki.CertificateExtension[] = [];
    if (dnsNames && dnsNames.length) {
      extensions.push({
        name: "subjectAltName",
        altNames: dnsNames.map((d) => ({ type: 2, value: d })),
      } as any);
    }
    if (extensions.length) {
      csr.setAttributes([{ name: "extensionRequest", extensions } as any]);
    }

    csr.sign(keys.privateKey, forge.md.sha256.create());
    if (!csr.verify()) {
      reply.code(500);
      return reply.send({ code: "CSR_VERIFY_FAILED", message: "generated CSR failed verification" });
    }

    const privateKeyPem = forge.pki.privateKeyToPem(keys.privateKey);
    const csrPem = forge.pki.certificationRequestToPem(csr);

    return reply.send({
      orgId,
      deviceId,
      keyType: "RSA",
      rsaBits: bits,
      privateKeyPem,
      csrPem,
    });
  });
}