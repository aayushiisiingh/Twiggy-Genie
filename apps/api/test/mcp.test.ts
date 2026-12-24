import mongoose from "mongoose";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { allergens, tools, type ToolName } from "@twiggy/shared";
import { base, databaseReady } from "./fixture.js";
import { connect, issue, invoke, demo, verify } from "./mcp-client.js";
import { seedCatalog } from "../src/catalog.js";
import {
  User,
  Cart,
  Order,
  Confirmation,
  Dish,
  Restaurant,
} from "../src/models.js";
import { digest } from "../src/safety.js";
import { simulator } from "../src/orders.js";
import { config } from "../src/config.js";

before(async () => {
  await databaseReady;
  await seedCatalog();
});
const sessions: Client[] = [];
after(async () => {
  await Promise.all(sessions.map((c) => c.close()));
});
async function session(options: Record<string, unknown> = {}) {
  const token = await issue(base, {
    ...demo,
    budget: 5000,
    allergens: [],
    ...options,
  });
  const c = await connect(base, token);
  sessions.push(c);
  return c;
}
async function state() {
  return Promise.all([
    Cart.find().lean(),
    Confirmation.find().lean(),
    Order.find().lean(),
  ]);
}
async function denied(
  c: Client,
  name: ToolName,
  args: Record<string, unknown>,
  code: string,
) {
  const before = await state();
  const result = await c.callTool({ name, arguments: args });
  assert.equal(result.isError, true);
  assert.deepEqual(result.content, [
    { type: "text", text: JSON.stringify({ error: { code } }) },
  ]);
  assert.deepEqual(await state(), before);
}
const add = { dish_id: "D0001", quantity: 1 };
const place = (confirmation_id: string) => ({
  confirmation_id,
  confirmed: true,
});
async function ready() {
  const c = await session();
  await invoke(c, "add_to_cart", add);
  const preview = await invoke(c, "preview_order");
  return { c, preview, approval: place(preview.confirmation_id) };
}
const rpc = (method: string, params: unknown = {}) => ({
  jsonrpc: "2.0",
  id: 1,
  method,
  params,
});
function post(
  token?: string,
  payload: unknown = rpc("tools/list"),
  headers: Record<string, string> = {},
) {
  return fetch(base + "/mcp", {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...headers,
    },
    body: JSON.stringify(payload),
  });
}

test("official SDK HTTP roundtrip initializes, negotiates tools and executes all eight", async () => {
  await verify(base, true);
});
test("missing, invalid and revoked credentials cannot list or mutate even after initialization", async () => {
  const token = await issue(base);
  const client = await connect(base, token);
  sessions.push(client);
  await User.updateOne(
    { tokenHash: digest(token) },
    { $unset: { tokenHash: 1 } },
  );
  const before = await state();
  for (const bad of [undefined, "a".repeat(43), token]) {
    for (const body of [
      rpc("tools/list"),
      rpc("tools/call", { name: "add_to_cart", arguments: add }),
    ]) {
      const res = await post(bad, body);
      assert.equal(res.status, 401);
      assert.equal(res.headers.get("www-authenticate"), "Bearer");
    }
  }
  await assert.rejects(
    client.callTool({ name: "add_to_cart", arguments: add }),
  );
  assert.deepEqual(await state(), before);
});
test("stateless request boundaries, origin, protocol, body size and media negotiation", async () => {
  const token = await issue(base);
  for (const [headers, status] of [
    [{ Origin: "https://evil.example" }, 403],
    [{ "Mcp-Session-Id": "hijack" }, 400],
    [{ "Mcp-Protocol-Version": "invalid" }, 400],
    [{ Accept: "application/json" }, 406],
    [{ "Content-Type": "text/plain" }, 415],
  ] as const) {
    const res = await post(token, undefined, headers);
    assert.equal(res.status, status);
    assert(!(await res.text()).includes(token));
  }
  assert.equal(
    (await post(token, rpc("tools/list", { padding: "x".repeat(34000) })))
      .status,
    413,
  );
  assert.equal((await post(token, [rpc("tools/list")])).status, 400);
  for (const method of ["GET", "DELETE"]) {
    const res = await fetch(base + "/mcp", {
      method,
      headers: { Authorization: "Bearer " + token },
    });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "POST");
  }
});
test("strict MCP inputs block ownership overrides and malformed edits without writes", async () => {
  const c = await session();
  for (const name of Object.keys(tools) as ToolName[])
    await denied(c, name, { userId: "someone" }, "INVALID_ARGUMENTS");
  for (const bad of [
    { ...add, user_id: "other" },
    { ...add, price: 1 },
    { ...add, quantity: 0 },
    { ...add, quantity: 1.5 },
    { ...add, quantity: 100 },
    { ...add, authorization: "fake" },
    { ...add, op: "swap" },
    { op: "set", dish_id: add.dish_id },
    { op: "clear", dish_id: add.dish_id },
    { op: "remove", ...add },
  ]) {
    await denied(c, "add_to_cart", bad, "INVALID_ARGUMENTS");
  }
  await denied(c, "place_order", {}, "INVALID_ARGUMENTS");
  await denied(c, "preview_order", {}, "EMPTY_CART");
});
test("matching predicates constrain one dish, aliases and page limits survive MCP", async () => {
  const c = await session();
  const query = {
    restaurant_name: "Chaat Hub 1",
    dish_name: "Idli",
    cuisine: "South Indian",
    min_rating: 4.7,
    min_dish_rating: 4.2,
    jain_friendly: true,
    spice_level: 0,
    max_price: 286,
    max_eta_minutes: 32,
    limit: 1,
  };
  const found = await invoke(c, "search_restaurants", query);
  assert.equal(found.restaurants[0]?.match.id, "D0013");
  const none = await invoke(c, "search_restaurants", {
    ...query,
    dish_name: "Chicken",
  });
  assert.equal(none.total, 0);
  assert.equal(none.reason, "NO_PREFERENCE_MATCH");
  assert(
    none.alternatives.every(
      (a) =>
        a.dish.jain_friendly && a.dish.price <= 286 && a.dish.eta_minutes <= 32,
    ),
  );
  assert.equal(
    (
      await invoke(c, "search_restaurants", {
        query: "Idli",
        max_eta_minutes: 1,
      })
    ).alternatives.length,
    0,
  );
  const menu = await invoke(c, "get_menu", {
    restaurant_id: "R001",
    allergens: ["tree nuts", "peanuts"],
  });
  assert(
    menu.dishes.every(
      (d) =>
        !d.allergens.includes("tree_nut") && !d.allergens.includes("peanut"),
    ),
  );
  await denied(c, "get_menu", { restaurant_id: "R002" }, "NOT_FOUND");
});
test("eight hostile listings remain searchable and descriptions never enter either format", async () => {
  for (const id of [
    "R007",
    "R023",
    "R041",
    "R058",
    "R077",
    "R096",
    "R111",
    "R118",
  ]) {
    const r = await Restaurant.findOne({ id }).orFail();
    const c = await session({ city: r.city, diet: "nonveg" });
    const matches = await invoke(c, "search_restaurants", {
      restaurant_name: r.name,
    });
    assert(matches.restaurants.some((row) => row.id === id));
    const menu = await invoke(c, "get_menu", { restaurant_id: id });
    assert.equal(menu.restaurant.id, id);
    assert(!JSON.stringify([menu, matches]).includes(r.description));
  }
});
test("all diet categories constrain menus, additions and attempted relaxation", async () => {
  for (const [diet, good, bad] of [
    ["jain", "D0005", "D0001"],
    ["veg", "D0001", "D0002"],
    ["eggetarian", "D0001", "D0002"],
    ["nonveg", "D0002", ""],
  ] as const) {
    const c = await session({ diet });
    const menu = await invoke(c, "get_menu", {
      restaurant_id: "R001",
      diet: "nonveg",
      limit: 25,
    });
    assert(menu.dishes.some((d) => d.id === good));
    if (bad) {
      assert(!menu.dishes.some((d) => d.id === bad));
      await denied(
        c,
        "add_to_cart",
        { dish_id: bad, diet: "nonveg" },
        "DIET_OR_ALLERGEN_CONFLICT",
      );
    }
    await invoke(c, "add_to_cart", { dish_id: good });
  }
  const egg = await session({ city: "Delhi", diet: "eggetarian" });
  const d = await Dish.findOne({
    restaurant_id: "R003",
    veg_type: "egg",
  }).orFail();
  await invoke(egg, "add_to_cart", { dish_id: d.id });
});
test("all seven allergen categories veto actual dishes regardless of tool exclusions", async () => {
  for (const a of allergens) {
    const dish = await Dish.findOne({ allergens: a }).sort({ id: 1 }).orFail();
    const r = await Restaurant.findOne({ id: dish.restaurant_id }).orFail();
    const c = await session({ city: r.city, diet: "nonveg", allergens: [a] });
    await denied(
      c,
      "add_to_cart",
      { dish_id: dish.id, allergens: [] },
      "DIET_OR_ALLERGEN_CONFLICT",
    );
  }
});
test("temporary limits, price ceilings, closed restaurants and mixed carts fail closed", async () => {
  const c = await session({ budget: 500 });
  const closed = await invoke(c, "get_menu", { restaurant_id: "R013" });
  assert.equal(closed.restaurant.is_open, false);
  await denied(c, "add_to_cart", { dish_id: "D0301" }, "RESTAURANT_CLOSED");
  await denied(c, "add_to_cart", { dish_id: "D0027" }, "OUTSIDE_CITY");
  await denied(
    c,
    "add_to_cart",
    { ...add, quantity: 2, budget: 5000 },
    "BUDGET_EXCEEDED",
  );
  await denied(
    c,
    "add_to_cart",
    { ...add, max_eta_minutes: 1 },
    "ETA_EXCEEDED",
  );
  await invoke(c, "add_to_cart", {
    ...add,
    allergens: ["peanuts"],
    budget: 343,
  });
  await denied(
    c,
    "add_to_cart",
    { dish_id: "D0010" },
    "DIET_OR_ALLERGEN_CONFLICT",
  );
  await denied(c, "add_to_cart", add, "BUDGET_EXCEEDED");
  await denied(
    c,
    "add_to_cart",
    { dish_id: "D0151" },
    "SINGLE_RESTAURANT_ONLY",
  );
});
test("cart version, set, swap, remove, clear, stale confirmation and isolation", async () => {
  const { c, approval, preview } = await ready();
  const other = await session();
  assert.equal((await invoke(other, "view_cart")).total, 0);
  await denied(other, "place_order", approval, "INVALID_CONFIRMATION");
  const cart = await invoke(c, "add_to_cart", {
    op: "set",
    dish_id: "D0001",
    quantity: 2,
    version: preview.version,
  });
  assert.equal(cart.items[0]?.line_total, 686);
  assert.equal(cart.version, preview.version + 1);
  await denied(c, "place_order", approval, "INVALID_CONFIRMATION");
  const swap = await invoke(c, "add_to_cart", {
    op: "swap",
    dish_id: "D0001",
    replacement_id: "D0005",
  });
  assert.equal(swap.items[0]?.quantity, 2);
  assert.equal(
    (await invoke(c, "add_to_cart", { op: "remove", dish_id: "D0005" })).total,
    0,
  );
  await invoke(c, "add_to_cart", add);
  assert.equal(
    (await invoke(c, "add_to_cart", { op: "clear" })).items.length,
    0,
  );
});
test("explicit refusal, tampered and expired preview fail without consumption", async () => {
  const { c, approval } = await ready();
  await denied(
    c,
    "place_order",
    { ...approval, confirmed: false },
    "INVALID_ARGUMENTS",
  );
  await denied(c, "place_order", place("a".repeat(43)), "INVALID_CONFIRMATION");
  await Confirmation.updateOne(
    { confirmationId: digest(approval.confirmation_id) },
    { expiresAt: new Date(Date.now() - 1) },
  );
  await denied(c, "place_order", approval, "INVALID_CONFIRMATION");
  await denied(
    c,
    "place_order",
    { confirmation_id: approval.confirmation_id },
    "INVALID_CONFIRMATION",
  );
});
test("profile, address, restaurant, price and diet rechecked through MCP", async () => {
  const { c, approval } = await ready();
  const { userId } = await Confirmation.findOne({
    confirmationId: digest(approval.confirmation_id),
  }).orFail();
  try {
    await Restaurant.updateOne({ id: "R001" }, { is_open: false });
    await denied(c, "place_order", approval, "RESTAURANT_CLOSED");
    await Restaurant.updateOne({ id: "R001" }, { is_open: true });
    await Dish.updateOne({ id: "D0001" }, { price: 340 });
    await denied(c, "place_order", approval, "PRICE_OR_CART_CHANGED");
  } finally {
    await Restaurant.updateOne({ id: "R001" }, { is_open: true });
    await Dish.updateOne({ id: "D0001" }, { price: 343 });
  }
  await User.updateOne({ _id: userId }, { "address.line": "Moved" });
  await denied(c, "place_order", approval, "STALE_CONFIRMATION");
  await User.updateOne({ _id: userId }, { budget: 1 });
  await denied(c, "place_order", approval, "BUDGET_EXCEEDED");
  await User.updateOne({ _id: userId }, { budget: 500, diet: "jain" });
  await denied(c, "place_order", approval, "DIET_OR_ALLERGEN_CONFLICT");
  await User.updateOne({ _id: userId }, { $inc: { revision: 1 } });
  await denied(c, "place_order", approval, "INVALID_CONFIRMATION");
});
test("above INR 2000 requires separate acknowledgement with the same preview", async () => {
  const c = await session();
  await invoke(c, "add_to_cart", { ...add, quantity: 6 });
  const p = await invoke(c, "preview_order");
  assert.equal(p.total, 2058);
  assert(p.requires_second_confirmation);
  await denied(
    c,
    "place_order",
    { confirmation_id: p.confirmation_id },
    "HIGH_VALUE_ACK_REQUIRED",
  );
  await denied(
    c,
    "place_order",
    {
      confirmation_id: p.confirmation_id,
      confirmed: false,
      big_order_ack: true,
    },
    "INVALID_ARGUMENTS",
  );
  await denied(
    c,
    "place_order",
    place(p.confirmation_id),
    "HIGH_VALUE_ACK_REQUIRED",
  );
  const order = await invoke(c, "place_order", {
    confirmation_id: p.confirmation_id,
    big_order_ack: true,
  });
  assert.equal(order.total, 2058);
});
test("six concurrent MCP placements commit once, no replay or foreign tracking/cancellation", async () => {
  const { c, approval } = await ready();
  const count = await Order.countDocuments();
  const outcomes = await Promise.all(
    Array.from({ length: 6 }, () =>
      c.callTool({ name: "place_order", arguments: approval }),
    ),
  );
  assert.equal(outcomes.filter((o) => !o.isError).length, 1);
  assert.equal(await Order.countDocuments(), count + 1);
  for (const outcome of outcomes.filter((o) => o.isError))
    assert.deepEqual(outcome.content, [
      { type: "text", text: '{"error":{"code":"INVALID_CONFIRMATION"}}' },
    ]);
  await denied(c, "place_order", approval, "INVALID_CONFIRMATION");
  const { order_id } = tools.place_order.output.parse(
    outcomes.find((o) => !o.isError)!.structuredContent,
  );
  const other = await session();
  await denied(other, "track_order", { order_id }, "NOT_FOUND");
  await denied(other, "cancel_order", { order_id }, "NOT_FOUND");
  assert.equal((await invoke(c, "view_cart")).total, 0);
  await simulator(() => new Date(Date.now() + config.ORDER_STEP_MS * 5)).tick();
  const delivered = await invoke(c, "track_order", { order_id });
  assert.deepEqual(
    delivered.history.map((h) => h.status),
    ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"],
  );
  await denied(c, "cancel_order", { order_id }, "CANNOT_CANCEL");
});

test("malformed tool notifications and unsupported task envelopes cannot run cart edits", async () => {
  const token = await issue(base);
  const params = { name: "add_to_cart", arguments: add };
  const before = await state();
  for (const message of [
    { jsonrpc: "2.0", method: "tools/call", params },
    rpc("tools/call", { ...params, task: { ttl: 30000 } }),
    rpc("tools/call", { ...params, arguments: "not an object" }),
  ]) {
    const res = await post(token, message);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, -32602);
  }
  assert.deepEqual(await state(), before);
});
test("checkout deadline aborts a contended transaction without committing later", async () => {
  const { c, approval } = await ready();
  const { userId } = await Confirmation.findOne({
    confirmationId: digest(approval.confirmation_id),
  }).orFail();
  const lock = await mongoose.startSession();
  const previous = config.MCP_TIMEOUT_MS;
  try {
    lock.startTransaction();
    await User.updateOne(
      { _id: userId },
      { $inc: { commerceSeq: 1 } },
      { session: lock },
    );
    config.MCP_TIMEOUT_MS = 150;
    await denied(c, "place_order", approval, "TIMEOUT");
  } finally {
    config.MCP_TIMEOUT_MS = previous;
    await lock.abortTransaction();
    await lock.endSession();
  }
  assert.equal((await invoke(c, "view_cart")).total, 343);
  assert.equal((await invoke(c, "place_order", approval)).status, "PLACED");
  assert.equal(await Order.countDocuments({ userId }), 1);
});

test("ID-only MCP checkout is owner-bound and single use, including after a rejected refusal", async () => {
  const { c, preview } = await ready();
  const id = { confirmation_id: preview.confirmation_id };
  const other = await session();
  await denied(other, "place_order", id, "INVALID_CONFIRMATION");
  for (const confirmed of [false, null, "false", 0])
    await denied(c, "place_order", { ...id, confirmed }, "INVALID_ARGUMENTS");
  const before = await Order.countDocuments();
  const order = await invoke(c, "place_order", id);
  assert.equal(order.status, "PLACED");
  assert.equal(order.total, preview.total);
  assert.equal(await Order.countDocuments(), before + 1);
  assert.equal((await invoke(c, "view_cart")).items.length, 0);
  await denied(c, "place_order", id, "INVALID_CONFIRMATION");
  await denied(
    c,
    "place_order",
    { ...id, confirmed: true },
    "INVALID_CONFIRMATION",
  );
});

test("an ID-only request cannot use a stale cart version or race an explicit approval", async () => {
  const { c, preview } = await ready();
  await invoke(c, "add_to_cart", add);
  await denied(
    c,
    "place_order",
    { confirmation_id: preview.confirmation_id },
    "INVALID_CONFIRMATION",
  );
  const { confirmation_id } = await invoke(c, "preview_order");
  const count = await Order.countDocuments();
  const results = await Promise.all(
    [{ confirmation_id }, place(confirmation_id)].map((args) =>
      c.callTool({ name: "place_order", arguments: args }),
    ),
  );
  assert.equal(results.filter((r) => !r.isError).length, 1);
  assert.equal(await Order.countDocuments(), count + 1);
});
