import pino from "pino";
export const createLogger = (name: string) =>
  pino({ name, level: process.env.LOG_LEVEL || "info", redact: ["req.headers.authorization"] });