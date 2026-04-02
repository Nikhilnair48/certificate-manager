import type { FastifyInstance } from "fastify";
import { createLogger, errors, s2sHeaders } from "@app/common-lib";
import axios from "axios";
import { parse } from "csv-parse/sync";
import { ZipFile } from "yazl";
import { upsertDevice } from "../repos/deviceRepo.js";

const log = createLogger("registrar");

type Row = { device_id: string; org_id: string; csr_input: string };

function toPemFromMaybeBase64(input: string): string {
  const v0 = (input || "").trim();
  if (!v0) return "";

  const v1 = v0.includes("\\n") ? v0.replace(/\\n/g, "\n") : v0;

  const looksPem =
    v1.includes("BEGIN CERTIFICATE REQUEST") ||
    v1.includes("BEGIN NEW CERTIFICATE REQUEST");

  if (looksPem) {
    return v1.replace(/\r\n/g, "\n");
  }

  try {
    const decoded = Buffer.from(v1, "base64").toString("utf8");
    if (
      decoded.includes("BEGIN CERTIFICATE REQUEST") ||
      decoded.includes("BEGIN NEW CERTIFICATE REQUEST")
    ) {
      return decoded.replace(/\r\n/g, "\n");
    }
  } catch {
    /* ignore */
  }
  return "";
}

export default async function route(app: FastifyInstance) {
  app.post("/v1/manual/bulk/issue", async (req, reply) => {
    const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";
    const PKI_URL = process.env.PKI_URL || "http://localhost:4010";
    const provided = (req.headers["x-service-key"] as string) || "";
    if (!SERVICE_KEY || provided !== SERVICE_KEY) throw errors.forbidden("invalid service key");

    const mp = await req.file({
      limits: { fileSize: Number(process.env.BULK_MAX_BYTES || 10 * 1024 * 1024) },
    });
    if (!mp) throw errors.validation("csv file field 'csv' required");
    if (mp.fieldname !== "csv") throw errors.validation("field must be named 'csv'");
    const buf = await mp.toBuffer();
    const text = buf.toString("utf8");

    let recs: Row[];
    try {
      const rows = parse(text, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
        bom: true,
        relax_quotes: true,
      });
      recs = rows.map((r: any) => ({
        device_id: String(r.device_id || r.deviceId || "").trim(),
        org_id: String(r.org_id || r.orgId || "").trim(),
        csr_input: String(r.csr_b64 || r.csr_pem || r.csr || "").trim(),
      }));
    } catch {
      throw errors.validation("invalid CSV");
    }

    const zip = new ZipFile();
    reply.header("Content-Type", "application/zip");
    reply.header("Content-Disposition", 'attachment; filename="cert-bundle.zip"');
    zip.outputStream.pipe(reply.raw);

    const results: string[] = ["device_id,org_id,status,serial,message"];

    for (const r of recs) {
      if (!r.device_id || !r.org_id || !r.csr_input) {
        results.push(`${r.device_id},${r.org_id},ERROR,,missing fields`);
        continue;
      }
      try {
        const csrPem = toPemFromMaybeBase64(r.csr_input);
        if (!csrPem) {
          results.push(`${r.device_id},${r.org_id},ERROR,,invalid csr field (expect PEM or base64(PEM))`);
          continue;
        }

        const resp = await axios.post(
          `${PKI_URL}/v1/certificates/issue`,
          { orgId: r.org_id, deviceId: r.device_id, csrPem },
          { headers: s2sHeaders(SERVICE_KEY) }
        );

        const { certPem, chainPem, meta } = resp.data as any;

        // refresh device snapshot
        try {
          await upsertDevice({
            orgId: r.org_id,
            deviceId: r.device_id,
            serial: meta?.serial,
            notAfter: meta?.notAfter,
          });
        } catch (e) {
          log.warn({ err: e, deviceId: r.device_id, orgId: r.org_id }, "snapshot upsert failed");
        }

        const dir = `${r.device_id}/`;
        zip.addBuffer(Buffer.from(certPem, "utf8"), `${dir}device.crt`);
        zip.addBuffer(Buffer.from(chainPem, "utf8"), `${dir}chain.pem`);
        results.push(`${r.device_id},${r.org_id},ISSUED,${meta?.serial || ""},ok`);
      } catch (e: any) {
        const msg = e?.response?.data?.message || e?.message || "error";
        results.push(`${r.device_id},${r.org_id},ERROR,,${String(msg).replaceAll(",", " ")}`);
      }
    }

    zip.addBuffer(Buffer.from(results.join("\n"), "utf8"), "results.csv");

    await new Promise<void>((resolve, reject) => {
      zip.outputStream.once("error", reject);
      zip.outputStream.once("end", resolve);
      zip.end();
    });
  });
}