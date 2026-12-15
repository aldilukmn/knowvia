import pino from "pino";

export const logger = pino({
  name: "knowvia",
  level:
    process.env.LOG_LEVEL ??
    (process.env.NODE_ENV === "production" ? "info" : "debug"),
});
