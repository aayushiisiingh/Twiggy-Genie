import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import mongoose from "mongoose";
import { app } from "../src/app.js";
import { seedCatalog } from "../src/catalog.js";
import { Order } from "../src/models.js";
import {
  liveProvider,
  type Provider,
  model,
  providerKey,
} from "../src/genie/provider.js";
import type { ChatEvent } from "@twiggy/shared";
if (!providerKey()) {
  console.error(
    "Live smoke skipped. Configure the provider API key in the ignored root .env.",
  );
  process.exitCode = 2;
} else {
  // Trace only tool names and public catalogue IDs, never arbitrary model text.
  const trace: Provider = async (ctx, tools, signal, meter) => {
    const plan = await liveProvider(ctx, tools, signal, meter);
    const ids = (value: unknown) => [
      ...new Set(
        JSON.stringify(value).match(/(?<=")(?:R\d{3}|D\d{4})(?=")/g) ?? [],
      ),
    ];
    console.log({
      observed: ctx.observations.map(ids),
      proposed: tools.some((t) => t.name === plan.name) ? plan.name : "unknown",
      ids: ids(plan.args),
    });
    return plan;
  };
  app.locals.genieProvider = trace;
  const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const server = app.listen(0, "127.0.0.1");
  try {
    await mongoose.connect(db.getUri());
    await seedCatalog();
    if (!server.listening) await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const base = "http://127.0.0.1:" + address.port + "/api/";
    const signup = await fetch(base + "auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Smoke",
        email: "smoke@example.com",
        password: randomBytes(24).toString("hex"),
        city: "Bengaluru",
        address: { line: "Example", lat: 13.04221, lng: 77.61355 },
        diet: "veg",
        allergens: ["peanut"],
        budget: 500,
      }),
    });
    assert.equal(signup.status, 201);
    const headers = {
      Cookie: signup.headers.get("set-cookie")!.split(";")[0]!,
      "Content-Type": "application/json",
    };
    const { conversationId, revision } = await (
      await fetch(base + "genie", { headers })
    ).json();
    const res = await fetch(base + "genie/turn", {
      method: "POST",
      headers,
      body: JSON.stringify({
        conversationId,
        revision,
        text: "Add one Mysore Masala Dosa from Chaat Hub 1 and show my preview.",
      }),
    });
    assert.equal(res.status, 200);
    const events: ChatEvent[] = (await res.text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    console.log({
      model,
      calls: events.flatMap((e) => (e.type === "tool_start" ? [e.name] : [])),
      usage: events.flatMap((e) => (e.type === "usage" ? [e.usage] : [])),
      preview: events.flatMap((e) =>
        e.type === "order_preview"
          ? [
              {
                ids: e.preview.items.map((i) => i.dish_id),
                total: e.preview.total,
                eta: e.preview.eta_minutes,
              },
            ]
          : [],
      ),
      errors: events.flatMap((e) => (e.type === "error" ? [e.code] : [])),
    });
    assert(
      events.some(
        (e) =>
          e.type === "order_preview" &&
          e.preview.items.some((i) => i.dish_id === "D0001"),
      ),
    );
    const calls = events.flatMap((e) =>
      e.type === "tool_start" ? [e.name] : [],
    );
    const search = calls.indexOf("search_restaurants");
    const menu = calls.indexOf("get_menu");
    const edit = calls.indexOf("add_to_cart");
    assert(
      search >= 0 &&
        menu > search &&
        edit > menu &&
        calls.indexOf("preview_order") > edit,
    );
    assert.equal(calls.filter((name) => name === "add_to_cart").length, 1);
    assert(!calls.includes("place_order"));
    assert(!events.some((e) => e.type === "order_placed"));
    assert.equal(await Order.countDocuments(), 0);
  } finally {
    server.close();
    await mongoose.disconnect();
    await db.stop();
  }
}
