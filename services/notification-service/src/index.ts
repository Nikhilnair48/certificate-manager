import "dotenv/config";
import Fastify from "fastify";
import form from "@fastify/formbody";
import { createLogger, errors } from "@app/common-lib";

import emailRoute from "./routes/email.post.route";
import smsRoute from "./routes/sms.post.route";
import healthRoute from "./routes/health.route";
import templatesRoute from "./routes/templates.get.route";

const log = createLogger("notification");
const app = Fastify({ loggerInstance: log });
app.register(form);

// Service-key auth (guard every /v1/* except health)
app.addHook("onRequest", async (req) => {
  const path = (req.url || "/").split("?")[0];
  if (path.startsWith("/v1") && path !== "/v1/health") {
    const key = req.headers["x-service-key"];
    if (!process.env.SERVICE_KEY || key !== process.env.SERVICE_KEY) {
      throw errors.forbidden("invalid service key");
    }
  }
});

// Routes
app.register(emailRoute);
app.register(smsRoute);
app.register(templatesRoute);
app.register(healthRoute);

const port = Number(process.env.PORT || 4003);
app.listen({ port, host: "0.0.0.0" }).catch((err) => {
  log.error(err);
  process.exit(1);
});