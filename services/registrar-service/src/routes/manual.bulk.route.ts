import type { FastifyPluginAsync } from "fastify";
import multipart from "@fastify/multipart";
import axios from "axios";
import JSZip from "jszip";
import { parse } from "csv-parse/sync";
import { errors } from "@app/common-lib";

type CsvRow = { device_id: string; org_id: string; csr_b64: string };

function streamToString(stream: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", reject);
  });
}

const route: FastifyPluginAsync = async (app) => {
  // ensure multipart is registered (idempotent)
  if (!(app as any).hasPlugin || !(app as any).hasPlugin("@fastify/multipart")) {
    await app.register(multipart, {
      attachFieldsToBody: false,
      limits: { files: 1, fileSize: (Number(process.env.BULK_MAX_BYTES) || 10 * 1024 * 1024) }, // 10MB default
    });
  }

  app.post("/v1/manual/bulk/issue", async (req, reply) => {
    const file = await (req as any).file();
    if (!file) throw errors.validation('multipart field "csv" (text/csv) is required');
    if (file.fieldname !== "csv") throw errors.validation('expected field name "csv"');

    const csvText = await streamToString(file.file);

    let rows: CsvRow[] = [];
    try {
      rows = parse(csvText, { columns: true, skip_empty_lines: true, trim: true }) as CsvRow[];
    } catch {
      throw errors.validation("invalid CSV");
    }

    const PKI_URL = process.env.PKI_URL || "http://localhost:4010";
    const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";

    const zip = new JSZip();
    const results: string[] = ["device_id,org_id,status,serial,message"];

    for (const row of rows) {
      const deviceId = row.device_id?.trim();
      const orgId = row.org_id?.trim();
      const b64 = row.csr_b64?.trim();

      if (!deviceId || !orgId || !b64) {
        results.push(`${deviceId || ""},${orgId || ""},REJECTED,,missing required fields`);
        continue;
      }

      // decode CSR
      let csrPem: string;
      try {
        csrPem = Buffer.from(b64, "base64").toString("utf8");
        if (!/-----BEGIN CERTIFICATE REQUEST-----/.test(csrPem)) {
          throw new Error("csr_b64 not PEM");
        }
      } catch {
        results.push(`${deviceId},${orgId},REJECTED,,invalid csr_b64`);
        continue;
      }

      // call PKI
      try {
        const r = await axios.post(
          `${PKI_URL}/v1/certificates/issue`,
          { orgId, deviceId, csrPem },
          { headers: { "x-service-key": SERVICE_KEY } }
        );
        const { certPem, chainPem, meta } = r.data || {};
        const dir = zip.folder(deviceId)!;
        dir.file("device.crt", certPem);
        dir.file("chain.pem", chainPem);
        results.push(`${deviceId},${orgId},ISSUED,${meta?.serial || ""},ok`);
      } catch (e: any) {
        const msg = e?.response?.data?.message || e?.message || "issue failed";
        results.push(`${deviceId},${orgId},REJECTED,,${msg.replace(/[\r\n,]+/g, " ")}`);
      }
    }

    zip.file("results.csv", results.join("\n"));

    const buf = await zip.generateAsync({ type: "nodebuffer" });
    reply
      .header("Content-Type", "application/zip")
      .header("Content-Disposition", 'attachment; filename="cert-bundle.zip"')
      .send(buf);
  });
};

export default route;