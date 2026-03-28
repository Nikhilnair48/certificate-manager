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
  // Verify DB connectivity early
  await ping();

  await app.listen({ port: PORT, host: "0.0.0.0" });
}

start().catch((err) => {
  app.log.error(err);
  process.exit(1);
});
