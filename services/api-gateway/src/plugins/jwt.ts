import type { FastifyPluginAsync } from "fastify";
import { jwtVerify } from "jose";

type JwtUser = {
  sub: string;
  org?: string | null;
  role?: string | null;
  sid?: string | null;
  iat?: number;
  exp?: number;
  iss?: string;
  aud?: string;
};

declare module "fastify" {
  interface FastifyRequest {
    user?: JwtUser;
  }
}

type Options = {
  /** Paths that should NOT require auth */
  publicPaths?: (string | RegExp)[];
};

const jwtPlugin: FastifyPluginAsync<Options> = async (app, opts) => {
  const ALG  = process.env.AUTH_JWT_ALG || "HS256";
  const ISS  = process.env.AUTH_ISS || "paravani-identity";
  const AUD  = process.env.AUTH_AUD || "paravani-api";
  const SKEW = Number(process.env.AUTH_CLOCK_SKEW_SEC || 60);
  const secret = new TextEncoder().encode(process.env.AUTH_JWT_SECRET || "dev-jwt-secret");

  const isPublic = (path: string) =>
    (opts.publicPaths || []).some(p =>
      typeof p === "string" ? path === p || path.startsWith(p) : (p as RegExp).test(path)
    );

  app.addHook("onRequest", async (req, reply) => {
    const path = req.routerPath || req.url || "";
    if (isPublic(path)) return;

    const auth = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) {
      return reply.code(401).send({ code: "UNAUTHORIZED", message: "missing bearer token" });
    }

    try {
      const token = auth.slice(7);
      const { payload } = await jwtVerify(token, secret, {
        algorithms: [ALG as any],
        issuer: ISS,
        audience: AUD,
        clockTolerance: SKEW
      });

      req.user = {
        sub: String(payload.sub),
        org: (payload as any).org ?? null,
        role: (payload as any).role ?? null,
        sid:  (payload as any).sid  ?? null,
        iat: payload.iat,
        exp: payload.exp,
        iss: payload.iss as string | undefined,
        aud: (Array.isArray(payload.aud) ? payload.aud[0] : payload.aud) as string | undefined
      };
    } catch (err) {
      req.log.warn({ err }, "jwt verify failed");
      return reply.code(401).send({ code: "UNAUTHORIZED", message: "invalid or expired token" });
    }
  });
};

export default jwtPlugin;