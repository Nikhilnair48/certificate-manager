import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { Readable } from "node:stream";
// If you're on Node <18, uncomment and install undici:
// import { fetch } from "undici";

/**
 * Identity Service reverse-proxy routes
 *
 * Env:
 *   IDENTITY_URL=http://localhost:4000
 */
const IDENTITY_URL = process.env.IDENTITY_URL ?? "http://localhost:4000";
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
  // Forward original path+query 1:1 (e.g., "/v1/auth/logout?x=1")
  return new URL(req.raw.url, IDENTITY_URL).toString();
}

function buildTargetUrlWithPath(path: string): string {
  // Forward specific path (used for prefixed health)
  return new URL(path, IDENTITY_URL).toString();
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
      // If Fastify gave us a raw string/buffer, forward as-is
      body = req.body as any;
    } else {
      // Non-JSON or unknown → stream raw request
      body = req.raw;
      // Node fetch requires duplex for streaming uploads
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
      // @ts-ignore - Node/undici specific for streaming request bodies
      ...(useStream ? { duplex: "half" } : {}),
      signal: controller.signal,
    } as any);
  } catch (err: any) {
    clearTimeout(t);
    if (err?.name === "AbortError") {
      reply.code(504);
      return reply.send({ error: "gateway_timeout", message: "Upstream did not respond in time" });
    }
    throw err; // let Fastify handle generic upstream errors (as requested)
  } finally {
    clearTimeout(t);
  }

  // Copy response headers (handle multi Set-Cookie)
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

  // Stream response when possible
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

const identityProxyRoutes: FastifyPluginAsync = async (app) => {
  // --- Health (prefixed at gateway) ---
  app.get("/identity/v1/health", async (req, reply) => forward(app, req, reply, "/v1/health"));

  // --- Identity surface (unprefixed paths) ---
  app.get("/v1/auth/me", async (req, reply) => forward(app, req, reply));

  app.post("/v1/auth/login/request", async (req, reply) => forward(app, req, reply));
  app.post("/v1/auth/login/verify", async (req, reply) => forward(app, req, reply));
  app.post("/v1/auth/login/password", async (req, reply) => forward(app, req, reply));
  app.post("/v1/auth/logout", async (req, reply) => forward(app, req, reply));
  app.post("/v1/auth/refresh", async (req, reply) => forward(app, req, reply));

  app.post("/v1/auth/mfa/setup/totp", async (req, reply) => forward(app, req, reply));
  app.post("/v1/auth/mfa/verify/totp", async (req, reply) => forward(app, req, reply));
  app.post("/v1/auth/mfa/verify/backup-code", async (req, reply) => forward(app, req, reply));
  app.post("/v1/auth/mfa/backup-codes/issue", async (req, reply) => forward(app, req, reply));

  app.get("/v1/_s2s/sessions/:sid/active", async (req, reply) => forward(app, req, reply));
};

export default identityProxyRoutes;
