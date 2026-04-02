// @app/common-lib/authGuard.ts
import type { FastifyReply, FastifyRequest } from "fastify";
import axios from "axios";
import { verifyAccess } from "./jwt"; // your existing JWT verifier

declare module "fastify" {
  interface FastifyRequest {
    user?: { sub: string; org: string | null; role: string; sid: string };
  }
}

type MakeGuardOpts = {
  identityBase: string;      // e.g., http://identity-service:4000
  serviceKey: string;        // x-service-key for S2S
  publicPaths?: RegExp[];    // paths to skip entirely
  optional?: boolean;        // true => no token allowed, just attach if present
  cacheTtlMs?: number;       // introspection cache (default 30s)
  propagateHeaders?: boolean;// add x-auth-* headers to the request for downstream
};

export function makeAuthGuard(opts: MakeGuardOpts) {
  const cache = new Map<string, { ok: boolean; exp: number }>();
  const ttl = opts.cacheTtlMs ?? 30_000;
  const base = opts.identityBase.replace(/\/+$/, "");

  return async function authGuard(req: FastifyRequest, reply: FastifyReply) {
    const path = (req.url || "/").split("?")[0];
    if (opts.publicPaths?.some((re) => re.test(path))) return;

    // Clean any user headers coming from the internet
    delete (req.headers as any)["x-auth-verified"];
    delete (req.headers as any)["x-user-id"];
    delete (req.headers as any)["x-org-id"];
    delete (req.headers as any)["x-role"];
    delete (req.headers as any)["x-session-id"];

    const auth = req.headers.authorization;

    if (!auth) {
      if (opts.optional) return;               // permissive: no token → allow
      return reply.code(401).send({ code: "UNAUTHENTICATED", message: "authorization required" });
    }

    // Verify JWT signature/exp
    let claims: any;
    try {
      claims = verifyAccess(auth.replace(/^Bearer\s+/i, ""));
    } catch {
      return reply.code(401).send({ code: "UNAUTHENTICATED", message: "invalid or expired token" });
    }

    // Introspect session (revocation / expiry in DB)
    const sid = String(claims.sid);
    const now = Date.now();
    const hit = cache.get(sid);

    if (!hit || hit.exp <= now) {
      try {
        const { data } = await axios.get(`${base}/v1/_s2s/sessions/${sid}/active`, {
          headers: { "x-service-key": opts.serviceKey },
          timeout: 5000,
        });
        const ok = !!data?.active;
        cache.set(sid, { ok, exp: now + ttl });
        if (!ok) return reply.code(401).send({ code: "UNAUTHENTICATED", message: "session revoked or expired" });
      } catch {
        // If the gateway is the single enforcement point, fail closed here
        return reply.code(502).send({ code: "AUTH_BACKEND", message: "session check failed" });
      }
    } else if (!hit.ok) {
      return reply.code(401).send({ code: "UNAUTHENTICATED", message: "session revoked or expired" });
    }

    // Attach to req (for handlers) and optionally propagate to downstream
    req.user = { sub: claims.sub, org: claims.org ?? null, role: claims.role, sid };

    if (opts.propagateHeaders) {
      // These will be forwarded by the gateway proxy
      (req.headers as any)["x-auth-verified"] = "true";
      (req.headers as any)["x-user-id"] = claims.sub;
      (req.headers as any)["x-org-id"] = claims.org ?? "";
      (req.headers as any)["x-role"] = claims.role ?? "";
      (req.headers as any)["x-session-id"] = sid;
    }
  };
}