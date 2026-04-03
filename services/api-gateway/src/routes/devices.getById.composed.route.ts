import type { FastifyPluginAsync } from "fastify";

/**
 * Composed "Get device by id" route.
 * Merges Registrar device info + latest PKI certificate (if any).
 *
 * Exposed at Gateway: GET /v1/devices/:deviceId
 * Downstream services:
 *   REGISTRAR_URL/v1/devices/:deviceId?orgId=...
 *   PKI_URL/v1/certificates?orgId=...&deviceId=...&limit=1
 *
 * Env:
 *   REGISTRAR_URL=http://localhost:4011
 *   PKI_URL=http://localhost:4010
 *   PROXY_TIMEOUT_MS=30000
 */
const REGISTRAR_URL = process.env.REGISTRAR_URL ?? "http://localhost:4011";
const PKI_URL = process.env.PKI_URL ?? "http://localhost:4010";
const PROXY_TIMEOUT_MS = Number(process.env.PROXY_TIMEOUT_MS ?? 30_000);

function pickHeader(h: any, name: string): string | undefined {
  const direct = h?.[name];
  const lower = h?.[name.toLowerCase()];
  const v = direct ?? lower;
  if (Array.isArray(v)) return v[0];
  return v as string | undefined;
}

async function fetchJson(
  url: string,
  opts: { method?: string; headers?: Record<string, string>; signal: AbortSignal }
) {
  const res = await fetch(url, {
    method: opts.method ?? "GET",
    headers: opts.headers,
    signal: opts.signal,
  } as any);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`Upstream ${url} responded ${res.status}: ${text?.slice(0, 200)}`);
    // @ts-ignore
    err.statusCode = res.status;
    throw err;
  }
  return res.json();
}

const devicesComposedRoute: FastifyPluginAsync = async (app) => {
  app.get<{
    Params: { deviceId: string };
    Querystring: { orgId?: string; includePem?: string | boolean };
  }>("/v1/devices/:deviceId", async (req, reply) => {
    const { deviceId } = req.params;

    // orgId can be provided as query (?orgId=...) or via x-org-id header
    const orgId = req.query.orgId || pickHeader(req.headers, "x-org-id");
    const userId = pickHeader(req.headers, "x-user-id");
    const auth = pickHeader(req.headers, "authorization");

    // Headers we’ll forward to downstream services
    const commonHeaders: Record<string, string> = { accept: "application/json" };
    if (auth) commonHeaders["authorization"] = auth;
    if (userId) commonHeaders["x-user-id"] = userId;
    if (orgId) commonHeaders["x-org-id"] = orgId; // forward header, even though registrar uses query

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);

    try {
      // 1) Registrar device (required) — registrar expects orgId as a QUERY PARAM
      const registrarUrl = new URL(`/v1/devices/${encodeURIComponent(deviceId)}`, REGISTRAR_URL);
      if (orgId) registrarUrl.searchParams.set("orgId", orgId);
      const device = await fetchJson(registrarUrl.toString(), {
        headers: commonHeaders,
        signal: controller.signal,
      });

      // 2) PKI latest cert for device (optional)
      let certificate: any = null;
      try {
        const pkiUrl = new URL("/v1/certificates", PKI_URL);
        if (orgId) pkiUrl.searchParams.set("orgId", orgId);
        pkiUrl.searchParams.set("deviceId", deviceId);
        pkiUrl.searchParams.set("limit", "1");

        const certResp = await fetchJson(pkiUrl.toString(), {
          headers: commonHeaders,
          signal: controller.signal,
        });

        const first = Array.isArray(certResp?.certificates) ? certResp.certificates[0] : undefined;
        if (first) {
          certificate = {
            serial: first.serial ?? first.meta?.serial,
            notBefore: first.not_before ?? first.meta?.notBefore,
            notAfter: first.not_after ?? first.meta?.notAfter,
            issuer: first.issuer_cn ?? first.meta?.issuer,
            certPem: first.cert_pem ?? certResp?.certPem,
            chainPem: first.chain_pem ?? certResp?.chainPem,
          };

          // allow caller to drop PEMs: ?includePem=false
          const includePemFlag = req.query.includePem;
          const includePem =
            typeof includePemFlag === "string"
              ? includePemFlag.toLowerCase() !== "false"
              : includePemFlag !== false;
          if (!includePem) {
            delete certificate.certPem;
            delete certificate.chainPem;
          }
        }
      } catch {
        certificate = null; // PKI absent is not fatal
      }

      reply.code(200).send({
        deviceId: device?.deviceId ?? deviceId,
        certificate,
        dataSources: ["registrar", ...(certificate ? ["pki"] : [])],
        omitted: Array.isArray(device?.omitted) ? device.omitted : [],
      });
    } catch (err: any) {
      const code = err?.statusCode && Number.isInteger(err.statusCode) ? err.statusCode : 502;
      reply.code(code).send({
        error: code === 404 ? "Not Found" : "Bad Gateway",
        message: err?.message ?? "Failed to compose device view",
      });
    } finally {
      clearTimeout(timer);
    }
  });
};

export default devicesComposedRoute;
