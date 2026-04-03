import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { Readable } from "node:stream";
// If you're on Node <18, uncomment and install undici:
// import { fetch } from "undici";

/**
 * IAM Service reverse-proxy routes
 *
 * Env:
 *   IAM_URL=http://localhost:4005
 *   PROXY_TIMEOUT_MS=30000   // optional override
 */
const IAM_URL = process.env.IAM_URL ?? "http://localhost:4005";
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

  // x-forwarded-*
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
  // Forward original path+query 1:1 (e.g., "/v1/permissions?x=1")
  return new URL(req.raw.url, IAM_URL).toString();
}

function buildTargetUrlWithPath(path: string): string {
  // Forward a specific path (used for the prefixed health endpoint)
  return new URL(path, IAM_URL).toString();
}

async function forward(_app: FastifyInstance, req: any, reply: any, overridePath?: string) {
  const target = overridePath ? buildTargetUrlWithPath(overridePath) : buildTargetUrlFromReq(req);
  const method = req.method.toUpperCase();
  const headers = extractForwardHeaders(req);

  // Prepare request body
  let body: any = undefined;
  let useStream = false;

  if (method !== "GET" && method !== "HEAD") {
    if (isJsonContent(headers) && (req.body !== undefined && req.body !== null && typeof req.body === "object")) {
      body = JSON.stringify(req.body);
      headers["content-type"] = headers["content-type"] ?? "application/json";
    } else if (typeof req.body === "string" || Buffer.isBuffer(req.body)) {
      body = req.body as any;
    } else {
      // Non-JSON or unknown → stream raw request
      body = req.raw;
      useStream = true;
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(target, {
      method,
      headers,
      body,
      // @ts-ignore - Node/undici option for streaming request bodies
      ...(useStream ? { duplex: "half" } : {}),
      signal: controller.signal,
    } as any);
  } catch (err: any) {
    clearTimeout(timeout);
    if (err?.name === "AbortError") {
      reply.code(504);
      return reply.send({ error: "gateway_timeout", message: "Upstream did not respond in time" });
    }
    throw err; // as discussed, we’re not custom-mapping other upstream errors right now
  } finally {
    clearTimeout(timeout);
  }

  // Copy response headers (with multi Set-Cookie support)
  const setCookies =
    (res.headers as any)?.getSetCookie?.() ??
    ((() => {
      const single = res.headers.get("set-cookie");
      return single ? [single] : [];
    })());

  for (const [k, v] of res.headers.entries()) {
    const key = k.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(key)) continue;
    if (key === "set-cookie") continue; // set in batch below
    reply.header(k, v);
  }
  if (setCookies.length) reply.header("set-cookie", setCookies);

  reply.code(res.status);

  // Stream response when possible (ZIPs, large payloads, etc.)
  const webStream: any = (res as any).body;
  if (webStream) {
    // Convert WHATWG ReadableStream to Node stream if needed
    // @ts-ignore
    const nodeStream = typeof webStream.pipe === "function" ? webStream : (Readable as any).fromWeb?.(webStream) ?? webStream;
    return reply.send(nodeStream);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  return reply.send(buf);
}

const iamProxyRoutes: FastifyPluginAsync = async (app) => {
  // --- Health (prefixed at gateway; forwarded to /v1/health downstream) ---
  app.get("/iam/v1/health", async (req, reply) => forward(app, req, reply, "/v1/health"));

  // --- IAM surface (unprefixed paths) ---
  // Permissions & role templates
  app.get("/v1/permissions", async (req, reply) => forward(app, req, reply));
  app.get("/v1/roles/templates", async (req, reply) => forward(app, req, reply));

  // Org roles CRUD
  app.get("/v1/organizations/:orgId/roles", async (req, reply) => forward(app, req, reply));
  app.get("/v1/organizations/:orgId/roles/:roleId", async (req, reply) => forward(app, req, reply));
  app.post("/v1/organizations/:orgId/roles", async (req, reply) => forward(app, req, reply));
  app.patch("/v1/organizations/:orgId/roles/:roleId", async (req, reply) => forward(app, req, reply));
  app.delete("/v1/organizations/:orgId/roles/:roleId", async (req, reply) => forward(app, req, reply));

  // Assign / unassign
  app.post("/v1/organizations/:orgId/roles/:roleId/assign", async (req, reply) => forward(app, req, reply));
  app.post("/v1/organizations/:orgId/roles/:roleId/unassign", async (req, reply) => forward(app, req, reply));

  // Internal S2S
  app.get("/v1/_s2s/organizations/:orgId/effective-permissions/:userId", async (req, reply) => forward(app, req, reply));
};

export default iamProxyRoutes;
