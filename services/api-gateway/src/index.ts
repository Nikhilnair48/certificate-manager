import 'dotenv/config';
import Fastify from "fastify";
import axios from "axios";
import { createLogger, errors } from "@app/common-lib";
import { z } from "zod";

const log = createLogger("gateway");
const app = Fastify({ logger: log });

// internal service URLs
const ID_URL = process.env.IDENTITY_URL || "http://localhost:4000";
const ORG_URL = process.env.ORG_URL || "http://localhost:4002";

// /login — both stages
app.post("/login", async (req, reply) => {
  const body = req.body as any;
  if (body.stage === "request") {
    const payload = z.object({ stage: z.literal("request"), phone: z.string(), organizationId: z.string() }).parse(body);
    const { data } = await axios.post(`${ID_URL}/v1/auth/login/request`, { phone: payload.phone, organizationId: payload.organizationId });
    return reply.send(data);
  } else if (body.stage === "verify") {
    const payload = z.object({ stage: z.literal("verify"), loginId: z.string(), otp: z.string() }).parse(body);
    const { data } = await axios.post(`${ID_URL}/v1/auth/login/verify`, { loginId: payload.loginId, otp: payload.otp });
    return reply.send(data);
  }
  throw errors.validation("stage must be 'request' or 'verify'");
});

// create organization
app.post("/organization", async (req, reply) => {
  const { name, tier } = z.object({ name: z.string(), tier: z.string().default("basic") }).parse(req.body);
  const { data } = await axios.post(`${ORG_URL}/v1/organizations`, { name, tier });
  return reply.code(201).send(data);
});

const port = Number(process.env.PORT || 4004);
app.listen({ port, host: "0.0.0.0" }).catch(e => { log.error(e); process.exit(1); });