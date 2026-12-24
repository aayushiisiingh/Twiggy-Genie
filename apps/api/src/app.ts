import { genie } from "./genie/routes.js";
import { commerce } from "./routes.js";
import { CommerceError } from "./safety.js";
import { ZodError } from "zod";
import express from "express";
import mongoose from "mongoose";
import { api } from "./auth.js";
import { handleMcp, mcpLimit } from "./mcp.js";
import { config } from "./config.js";
export const app = express();
app.disable("x-powered-by");
if (config.TRUST_PROXY_HOPS) app.set("trust proxy", config.TRUST_PROXY_HOPS);
if (process.env.NODE_ENV === "production") {
  app.use((_req, res, next) => {
    res.set({
      "Content-Security-Policy":
        "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
      "Permissions-Policy": "microphone=(self), camera=(), geolocation=()",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    next();
  });
}
app.all(
  "/mcp",
  mcpLimit,
  express.json({ limit: "32kb", inflate: false }),
  handleMcp,
);
app.use(express.json({ limit: "32kb" }));
app.get("/health", (_, res) => {
  res.json({ status: "ok" });
});
app.get("/ready", async (_, res) => {
  try {
    const { db, readyState } = mongoose.connection;
    if (!db || readyState !== 1) throw new Error();
    // Leave time to return 503 inside Render's five-second probe deadline.
    await db.admin().ping({ timeoutMS: 3000 });
    res.json({ status: "ready" });
  } catch {
    res.status(503).json({ status: "unavailable" });
  }
});
app.use("/api", api, genie, commerce);

const errors: express.ErrorRequestHandler = (err, _req, res, _next) => {
  if (res.headersSent) {
    res.end();
    return;
  }
  if (_req.path === "/mcp") {
    const status = [400, 413, 415].includes(err.status) ? err.status : 500;
    res.status(status).json({
      jsonrpc: "2.0",
      id: null,
      error:
        status === 400
          ? { code: -32700, message: "Parse error" }
          : {
              code: -32603,
              message:
                status === 500 ? "Internal error" : "Unsupported request body",
            },
    });
    return;
  }
  if (err instanceof CommerceError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: "INVALID_REQUEST",
      fields: err.issues.map((i) => i.path.join(".")),
    });
    return;
  }
  if (err.code === 20) {
    res.status(503).json({ error: "REPLICA_SET_REQUIRED" });
    return;
  }
  if (err.code === 11000) {
    res.status(409).json({ error: "ACCOUNT_CONFLICT" });
    return;
  }
  if (err.name === "VersionError") {
    res.status(409).json({ error: "STALE_CART" });
    return;
  }
  const status = err.status === 400 || err.status === 413 ? err.status : 500;
  res
    .status(status)
    .json({ error: status === 500 ? "INTERNAL_ERROR" : "INVALID_REQUEST" });
};
app.use(errors);
