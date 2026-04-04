import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { Readable } from "node:stream";
// import { fetch } from "undici"; // Node <18

/**
 * Organization Service reverse-proxy routes
 *
 * Env:
 *   ORG_URL=http://localhost:4002
 */
const ORG_URL = process.env.ORG_URL ?? "http://localhost:4002";
const PROXY_TIMEOUT_MS = Number(process.env.PROXY_TIMEOUT_MS ?? 30_000);

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

function extractForwardHeaders(req: any): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers ?? {})) {
    if (!k) continue;
    const key = k.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(key)) continue;
    if (Array.isArray(v)) headers[key] = v.join(", ");
    else if (typeof v === "string") headers[key] = v;
    else if (v != null) headers[key] = String(v);
  }

  const clientIp = (req.ip ?? req.socket?.remoteAddress ?? "").toString();
  headers["x-forwarded-for"] = headers["x-forwarded-for"]
    ? `${headers["x-forwarded-for"]}, ${clientIp}`
    : clientIp;
  headers["x-forwarded-host"] = headers["x-forwarded-host"] ?? (req.headers?.host ?? "");
  const proto = req.headers?.["x-forwarded-proto"] ?? (req.protocol ?? "http");
  headers["x-forwarded-proto"] = Array.isArray(proto) ? proto[0] : String(proto);

  return headers;
}

function isJsonContent(headers: Record<string, string>): boolean {
  const ct = headers["content-type"];
  return !!ct && ct.toLowerCase().includes("application/json");
}

function buildTargetUrlFromReq(req: any): string {
  return new URL(req.raw.url, ORG_URL).toString();
}
function buildTargetUrlWithPath(path: string): string {
  return new URL(path, ORG_URL).toString();
}

async function forward(_app: FastifyInstance, req: any, reply: any, overridePath?: string) {
  const target = overridePath ? buildTargetUrlWithPath(overridePath) : buildTargetUrlFromReq(req);
  const method = req.method.toUpperCase();
  const headers = extractForwardHeaders(req);

  let body: any = undefined;
  let useStream = false;

  if (method !== "GET" && method !== "HEAD") {
    if (isJsonContent(headers) && (req.body !== undefined && req.body !== null && typeof req.body === "object")) {
      body = JSON.stringify(req.body);
      headers["content-type"] = headers["content-type"] ?? "application/json";
    } else if (typeof req.body === "string" || Buffer.isBuffer(req.body)) {
      body = req.body as any;
    } else {
      body = req.raw;
      useStream = true;
    }
  }

  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(target, {
      method,
      headers,
      body,
      // @ts-ignore
      ...(useStream ? { duplex: "half" } : {}),
      signal: controller.signal,
    } as any);
  } catch (err: any) {
    clearTimeout(t);
    if (err?.name === "AbortError") {
      reply.code(504);
      return reply.send({ error: "gateway_timeout", message: "Upstream did not respond in time" });
    }
    throw err;
  } finally {
    clearTimeout(t);
  }

  const setCookies =
    (res.headers as any)?.getSetCookie?.() ??
    ((() => {
      const single = res.headers.get("set-cookie");
      return single ? [single] : [];
    })());

  for (const [k, v] of res.headers.entries()) {
    const key = k.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(key)) continue;
    if (key === "set-cookie") continue;
    reply.header(k, v);
  }
  if (setCookies.length) reply.header("set-cookie", setCookies);

  reply.code(res.status);

  const webStream: any = (res as any).body;
  if (webStream) {
    // @ts-ignore
    const nodeStream = typeof webStream.pipe === "function" ? webStream : (Readable as any).fromWeb?.(webStream) ?? webStream;
    return reply.send(nodeStream);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  return reply.send(buf);
}

const orgProxyRoutes: FastifyPluginAsync = async (app) => {
  // --- Health (prefixed at gateway) ---
  app.get("/org/v1/health", async (req, reply) => forward(app, req, reply, "/v1/health"));

  // --- Organizations (unprefixed paths) ---
  app.get("/v1/organizations", async (req, reply) => forward(app, req, reply));
  app.post("/v1/organizations", async (req, reply) => forward(app, req, reply));
  app.get("/v1/organizations/:id", async (req, reply) => forward(app, req, reply));
  app.patch("/v1/organizations/:id", async (req, reply) => forward(app, req, reply));

  // Memberships
  app.get("/v1/organizations/:id/memberships", async (req, reply) => forward(app, req, reply));
  app.post("/v1/organizations/:id/memberships", async (req, reply) => forward(app, req, reply));
  app.patch("/v1/organizations/:id/memberships/:membershipId", async (req, reply) => forward(app, req, reply));

  // Invites
  app.post("/v1/organizations/:id/invites", async (req, reply) => forward(app, req, reply));
  app.post("/v1/invites/accept", async (req, reply) => forward(app, req, reply));

  // Internal S2S
  app.get("/v1/_s2s/organizations/:orgId/memberships/by-user/:userId", async (req, reply) => forward(app, req, reply));
};

export default orgProxyRoutes;
