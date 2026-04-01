import "dotenv/config";
import Fastify from "fastify";
import { createLogger, assertS2S } from "@app/common-lib";
import health from "./routes/health.route.js";
import usersPost from "./routes/users.post.route.js";
import usersGet from "./routes/users.get.route.js";
import usersList from "./routes/users.list.route.js";
import usersPatch from "./routes/users.patch.route.js";
import usersDeactivate from "./routes/users.deactivate.route.js";
import usersLookupInternal from "./routes/users.lookup.internal.route.js";
import { ping } from "./db.js";

const log = createLogger("user");
const app = Fastify({ loggerInstance: log });

const PORT = Number(process.env.PORT || 4001);
const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";

// Map JWT errors to 401 instead of bubbling as 500
app.setErrorHandler((err, _req, reply) => {
  const msg = String(err?.message || "");
  if (err?.name === "TokenExpiredError" || /jwt expired/i.test(msg)) {
    return reply.code(401).send({ code: "UNAUTHENTICATED", message: "jwt expired" });
  }
  if (err?.name === "JsonWebTokenError") {
    return reply.code(401).send({ code: "UNAUTHENTICATED", message: "invalid token" });
  }
  reply.send(err); // everything else unchanged
});

// Keep S2S protection for internal endpoints
app.addHook("onRequest", async (req) => {
  const p = req.routerPath || req.url || "";
  if (p.includes("/_s2s/")) {
    assertS2S(req, SERVICE_KEY);
  }
});

// Wire routes
app.register(health);
app.register(usersPost);
app.register(usersGet);
app.register(usersList);
app.register(usersPatch);
app.register(usersDeactivate);
app.register(usersLookupInternal);

async function start() {
  await ping(); // fail-fast on DB
  await app.listen({ port: PORT, host: "0.0.0.0" });
}

start().catch((err) => {
  app.log.error(err);
  process.exit(1);
});