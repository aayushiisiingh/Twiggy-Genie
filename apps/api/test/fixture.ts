import { before, after } from "node:test";
import assert from "node:assert/strict";
import { User, Cart, Order, Confirmation } from "../src/models.js";
import { once } from "node:events";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import mongoose from "mongoose";
import { app } from "../src/app.js";
let db: MongoMemoryReplSet;
const server = app.listen(0, "127.0.0.1");
export let base: string;
export const databaseReady = (async () => {
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  base = "http://127.0.0.1:" + address.port;
  assert.equal((await fetch(base + "/ready")).status, 503);
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  await Promise.all([
    User.init(),
    Cart.init(),
    Order.init(),
    Confirmation.init(),
  ]);
})();
before(() => databaseReady);
after(async () => {
  server.close();
  await mongoose.disconnect();
  await db?.stop();
});
