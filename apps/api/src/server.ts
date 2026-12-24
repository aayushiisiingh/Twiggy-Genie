import { simulator } from "./orders.js";
import mongoose from "mongoose";
import { config } from "./config.js";
import { app } from "./app.js";
import express from "express";
import { fileURLToPath } from "node:url";
import { accessSync } from "node:fs";
if (process.env.NODE_ENV === "production") {
  if (!process.env.MONGODB_URI) throw Error("Set MONGODB_URI explicitly");
  const root = new URL("../../web/dist/", import.meta.url);
  accessSync(new URL("index.html", root));
  app.use(
    express.static(fileURLToPath(root), { redirect: false, dotfiles: "deny" }),
  );
} else if (config.BIND_HOST !== "127.0.0.1") {
  throw Error("External binding requires production mode");
}
await mongoose.connect(config.MONGODB_URI);
await Promise.all(
  mongoose.modelNames().map((name) => mongoose.model(name).init()),
);
const stopSimulator = simulator().start();
const shutdown = new AbortController();
app.locals.shutdownSignal = shutdown.signal;
const server = app.listen(config.PORT, config.BIND_HOST, () =>
  console.log("Twiggy API listening on", config.PORT),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    stopSimulator();
    server.close(() => void mongoose.disconnect());
    // Long-lived tracking connections otherwise keep server.close() pending.
    shutdown.abort();
  });
