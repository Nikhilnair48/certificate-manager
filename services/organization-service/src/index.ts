import "dotenv/config";
import Fastify from "fastify";
import { createLogger, assertS2S } from "@app/common-lib";
import { query } from "./db.js";

import health from "./routes/health.route.js";
import orgGet from "./routes/organizations.get.route.js";
import orgPost from "./routes/organizations.post.route.js";
import orgList from "./routes/organizations.list.route.js";
import orgPatch from "./routes/organizations.patch.route.js";
import mbrPost from "./routes/memberships.post.route.js";
import mbrList from "./routes/memberships.list.route.js";
import mbrPatch from "./routes/memberships.patch.route.js";
import mbrGetInternal from "./routes/memberships.get.internal.route.js";
import invPost from "./routes/invites.post.route.js";
import invAccept from "./routes/invites.accept.route.js";

const log = createLogger("organization");
const app = Fastify({ loggerInstance: log });

const PORT = Number(process.env.PORT || 4002);
const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";

// Map JWT errors to 401
app.setErrorHandler((err, _req, reply) => {
  const msg = String(err?.message || "");
  if (err?.name === "TokenExpiredError" || /jwt expired/i.test(msg)) {
    return reply.code(401).send({ code: "UNAUTHENTICATED", message: "jwt expired" });
  }
  if (err?.name === "JsonWebTokenError") {
    return reply.code(401).send({ code: "UNAUTHENTICATED", message: "invalid token" });
  }
  reply.send(err);
});

// Keep S2S for internal routes
app.addHook("onRequest", async (req) => {
  const p = req.routerPath || req.url || "";
  if (p.startsWith("/v1/_s2s/")) {
    assertS2S(req, SERVICE_KEY);
  }
});

app.register(health);
app.register(orgPost);
app.register(orgGet);
app.register(orgList);
app.register(orgPatch);
app.register(mbrPost);
app.register(mbrList);
app.register(mbrPatch);
app.register(mbrGetInternal);
app.register(invPost);
app.register(invAccept);

app
  .listen({ port: PORT, host: "0.0.0.0" })
  .then(async () => {
    app.log.info("Server listening");
    try {
      await query("select 1");
      app.log.info("DB connected");
    } catch (e) {
      app.log.error(e, "DB connection failed");
    }
  })
  .catch((err) => {
    app.log.error(err);
    process.exit(1);
  });