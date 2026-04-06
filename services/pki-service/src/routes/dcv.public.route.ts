import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { getDcvByHostAndFile } from "../repos/publicCertRepo.js";

function normalizeHost(h?: string): string {
  if (!h) return "";
  // Some proxies may send a comma-separated x-forwarded-host chain
  const first = h.split(",")[0]?.trim() ?? "";
  // Drop :port if present; compare case-insensitively in DB
  return first.split(":")[0].toLowerCase();
}

export default fp(async function dcvPublicRoute(app: FastifyInstance) {
  app.get<{ Params: { filename: string } }>(
    "/.well-known/pki-validation/:filename",
    async (req, reply) => {
      const rawHost =
        (req.headers["x-forwarded-host"] as string) ||
        (req.headers.host as string) ||
        "";
      const domain = normalizeHost(rawHost);
      const { filename } = req.params;

      if (!domain || !filename) {
        return reply.code(400).send("Bad Request");
      }

      const row = await getDcvByHostAndFile(domain, filename);
      if (!row) {
        return reply
          .code(404)
          .header("Cache-Control", "no-store")
          .type("text/plain")
          .send("Not Found");
      }

      return reply
        .code(200)
        .header("Cache-Control", "no-store")
        .type("text/plain")
        .send(row.content);
    }
  );
});