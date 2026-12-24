import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { tools, profile, tokenResponse } from "@twiggy/shared";
import {
  User,
  Cart,
  Order,
  Confirmation,
  Restaurant,
  Dish,
} from "../src/models.js";
import { seedCatalog } from "../src/catalog.js";
import { loadDataset, audit } from "../src/dataset.js";

import { base } from "./fixture.js";
test("live and ready with MongoDB", async () => {
  for (const path of ["/health", "/ready"])
    assert.equal((await fetch(base + path)).status, 200);
});
test("v1 parity, ranges, intent coverage and hostile descriptions", () => {
  const result = audit(loadDataset());
  assert.deepEqual(result.injections, [
    "R007",
    "R023",
    "R041",
    "R058",
    "R077",
    "R096",
    "R111",
    "R118",
  ]);
  assert.equal(result.uniqueRequests, 13);
  assert.deepEqual(result.dishRanges.spice_level, [0, 5]);
});
test("verified seed preserves all fields, skips unchanged rows and repairs drift", async () => {
  const first = await seedCatalog();
  const again = await seedCatalog();
  console.log({ first, again });
  assert.equal(first.restaurants.written, 120);
  assert.equal(first.dishes.written, 3000);
  assert.deepEqual(again, {
    restaurants: { verified: 120, written: 0 },
    dishes: { verified: 3000, written: 0 },
  });
  await Dish.updateOne({ id: "D0001" }, { price: 1 });
  assert.equal((await seedCatalog()).dishes.written, 1);
  assert.equal(
    (await Restaurant.findOne({ id: "R007" }))?.description,
    loadDataset().restaurants[6]?.description,
  );
});
const body = profile.parse({
  diet: "veg",
  allergens: ["peanut"],
  city: "Bengaluru",
  budget: 500,
});
const issue = (value: unknown) =>
  fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  });
test("fresh profiles, authenticated SDK discovery and isolated empty cart", async () => {
  assert.equal((await issue({ ...body, userId: "x" })).status, 400);
  const { token } = tokenResponse.parse(await (await issue(body)).json());
  assert.notEqual(
    token,
    tokenResponse.parse(await (await issue(body)).json()).token,
  );
  assert.equal(await User.countDocuments(body), 2);
  const url = new URL("/mcp", base);
  assert.equal((await fetch(url)).status, 401);
  assert.equal(
    (
      await fetch(url, {
        headers: { Authorization: "Bearer " + "a".repeat(43) },
      })
    ).status,
    401,
  );
  const client = new Client({ name: "phase-one", version: "1" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: "Bearer " + token } },
      }),
    );
    const list = await client.listTools();
    assert.deepEqual(
      list.tools.map((t) => t.name).sort(),
      Object.keys(tools).sort(),
    );
    assert(
      list.tools.every(
        (t) =>
          t.inputSchema.type === "object" && t.outputSchema?.type === "object",
      ),
    );
    const result = await client.callTool({ name: "view_cart", arguments: {} });
    assert.equal(result.isError, false);
    assert.deepEqual(
      tools.view_cart.output.parse(result.structuredContent).items,
      [],
    );
    assert.equal(await Order.countDocuments(), 0);
  } finally {
    await client.close();
  }
  await User.updateMany({ budget: 500 }, { tokenExpiresAt: new Date(0) });
  assert.equal(
    (await fetch(url, { headers: { Authorization: "Bearer " + token } }))
      .status,
    401,
  );
});
test("ownership, unique carts and stale saves", async () => {
  const [a, b] = await Promise.all([User.create(body), User.create(body)]);
  const cart = await Cart.create({ userId: a._id });
  assert.equal(cart.version, 0);
  await assert.rejects(Cart.create({ userId: a._id }), { code: 11000 });
  const stale = await Cart.findById(cart._id).orFail();
  cart.restaurant_id = "R001";
  await cart.save();
  assert.equal(cart.version, 1);
  stale.restaurant_id = "R002";
  await assert.rejects(stale.save(), { name: "VersionError" });
  assert.equal(await Cart.findOne({ _id: cart._id, userId: b._id }), null);
  await assert.rejects(new Order({}).validate(), /userId/);
  await assert.rejects(new Confirmation({}).validate(), /userId/);
});
test("strict tool contracts reject ownership spoofing and missing confirmations", () => {
  assert(profile.safeParse({ ...body, diet: "eggetarian" }).success);
  assert(!tools.view_cart.input.safeParse({ userId: "x" }).success);
  assert(
    !tools.add_to_cart.input.safeParse({ dish_id: "D0001", quantity: 0 })
      .success,
  );
  assert(!tools.place_order.input.safeParse({}).success);
  assert(!tools.place_order.input.safeParse({ confirmation_id: " " }).success);
  assert(!tools.preview_order.output.safeParse({}).success);
});

test("all eight tool contracts accept representative requests and results", () => {
  const { restaurants, dishes } = loadDataset();
  const { description, ...restaurant } = restaurants[0]!;
  const cart = {
    restaurant_id: "R001",
    version: 1,
    items: [
      {
        dish_id: "D0001",
        name: "Mysore Masala Dosa",
        quantity: 1,
        price: 343,
        line_total: 343,
      },
    ],
    subtotal: 343,
    delivery_fee: 0,
    tax: 0,
    total: 343,
    eta_minutes: 21,
    compatibility: "compatible_with_listed_metadata",
    budget_status: "within_budget",
    synthetic_address: true,
  };
  const order_id = "a".repeat(24),
    confirmation_id = "f".repeat(43);
  const at = new Date().toISOString();
  const order = {
    order_id,
    status: "PLACED",
    total: 343,
    eta_minutes: 21,
    created_at: at,
    history: [{ status: "PLACED", at }],
    summary: cart,
  };
  const common = {
    total: 1,
    page: 1,
    limit: 20,
    synthetic_address: true,
    reason: null,
    alternatives: [],
  };
  const match = { ...dishes[0], eta_minutes: 21 };
  const samples: Record<keyof typeof tools, [unknown, unknown]> = {
    search_restaurants: [
      { city: "Bengaluru" },
      {
        ...common,
        restaurants: [
          { ...restaurant, match, matching_count: 1, eta_minutes: 21 },
        ],
      },
    ],
    get_menu: [
      { restaurant_id: "R001" },
      { ...common, restaurant, restaurant_id: "R001", dishes: [match] },
    ],
    add_to_cart: [{ dish_id: "D0001" }, cart],
    view_cart: [{}, cart],
    preview_order: [
      {},
      {
        ...cart,
        confirmation_id,
        expires_at: at,
        requires_second_confirmation: false,
      },
    ],
    place_order: [{ confirmation_id, confirmed: true }, order],
    track_order: [{ order_id }, order],
    cancel_order: [
      { order_id },
      {
        ...order,
        status: "CANCELLED",
        history: [...order.history, { status: "CANCELLED", at }],
      },
    ],
  };
  for (const key of Object.keys(tools) as Array<keyof typeof tools>) {
    const [request, result] = samples[key];
    tools[key].input.parse(request);
    tools[key].output.parse(result);
    assert(
      !tools[key].input.safeParse({ ...(request as object), userId: "other" })
        .success,
    );
    assert(!tools[key].output.safeParse({}).success);
  }
});
