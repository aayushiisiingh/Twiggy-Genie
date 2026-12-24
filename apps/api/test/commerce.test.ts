import { before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  allergens,
  diets,
  constraints,
  type Preferences,
} from "@twiggy/shared";
import { base, databaseReady } from "./fixture.js";
import { seedCatalog } from "../src/catalog.js";
import {
  User,
  Order,
  Cart,
  Confirmation,
  Dish,
  Restaurant,
} from "../src/models.js";
import { search } from "../src/discovery.js";
import {
  editCart,
  previewOrder,
  placeOrder,
  viewCart,
} from "../src/checkout.js";
import { travelMinutes, permits, digest } from "../src/safety.js";
import { simulator, cancel, track, orderEvents } from "../src/orders.js";
import type { Identity } from "../src/ownership.js";

before(async () => {
  await databaseReady;
  assert((await mongoose.connection.db!.admin().command({ hello: 1 })).setName);
  await seedCatalog();
});
function account(extra: Partial<Preferences> = {}) {
  return User.create({
    diet: "nonveg",
    allergens: [],
    budget: 5000,
    city: "Bengaluru",
    address: { line: "Test", lat: 13.04221, lng: 77.61355 },
    ...extra,
  });
}
const add = { op: "add", dish_id: "D0001" };
const approve = (confirmation_id: string) => ({
  confirmation_id,
  confirmed: true,
});
async function ready() {
  const u = await account();
  await editCart(u, add);
  const p = await previewOrder(u);
  return { u, p, body: approve(p.confirmation_id) };
}
async function unchanged(
  u: Identity,
  operation: () => Promise<unknown>,
  reason?: RegExp,
) {
  const read = async () => [
    await Cart.findOne({ userId: u._id }).lean(),
    await Order.countDocuments({ userId: u._id }),
    await Confirmation.find({ userId: u._id }).lean(),
  ];
  const before = await read();
  await assert.rejects(operation, reason ?? /.+/);
  assert.deepEqual(await read(), before);
}
test("real combined filters require a single matching dish, including spice zero and ETA", async () => {
  const user = await account();
  const query = {
    restaurant_name: "Chaat Hub 1",
    dish_name: "Idli",
    cuisine: "South Indian",
    min_restaurant_rating: "4.7",
    min_dish_rating: "4.2",
    spice_level: "0",
    jain_friendly: "true",
    max_price: "286",
    max_eta_minutes: "12",
    is_open: "true",
  };
  const r = await search(user, query);
  assert("restaurants" in r);
  assert.equal(r.restaurants[0]?.id, "R001");
  assert.equal(r.restaurants[0]?.match?.id, "D0013");
  const menu = await search(user, query, "R001");
  assert("dishes" in menu);
  assert.equal(menu.dishes[0]?.eta_minutes, 12);
  const impossible = await search(
    user,
    { dish_name: "Chettinad Chicken", diet: "veg" },
    "R001",
  );
  assert.equal(impossible.total, 0);
  assert(impossible.alternatives.every((a) => a.dish?.veg_type === "veg"));
  const timed = await search(user, { max_eta_minutes: "9" }, "R001");
  assert.equal(timed.total, 0);
  assert.deepEqual(timed.alternatives, []);
  await assert.rejects(search(user, { city: "Delhi" }), /OUTSIDE_CITY/);
  await assert.rejects(search(user, {}, "R002"), /NOT_FOUND/);
});
test("deterministic pagination, availability and all 8 injection records retain safe IDs", async () => {
  const user = await account();
  const first = await search(user, { limit: 3 });
  assert.deepEqual(first, await search(user, { limit: 3 }));
  const second = await search(user, { limit: 3, page: 2 });
  assert("restaurants" in first && "restaurants" in second);
  assert.equal(
    new Set([...first.restaurants, ...second.restaurants].map((r) => r.id))
      .size,
    6,
  );
  const closed = await search(user, { is_open: "false" });
  assert(
    "restaurants" in closed && closed.restaurants.some((r) => r.id === "R013"),
  );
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
    const owner = await account({ city: r.city });
    const result = await search(owner, { restaurant_name: r.name });
    assert(
      "restaurants" in result && result.restaurants.some((v) => v.id === id),
    );
    for (const output of [result, await search(owner, {}, id)]) {
      assert(!JSON.stringify(output).includes("description"));
      assert(!JSON.stringify(output).includes(r.description));
    }
  }
});
test("all diets, allergen categories and normalized aliases", () => {
  for (const diet of diets) {
    for (const veg_type of ["veg", "egg", "nonveg"] as const) {
      const candidate = { veg_type, jain_friendly: false, allergens: [] };
      assert.equal(
        permits({ diet }, candidate),
        diet === "nonveg" ||
          (diet === "eggetarian" && veg_type !== "nonveg") ||
          (diet === "veg" && veg_type === "veg"),
      );
    }
  }
  for (const allergen of allergens) {
    const p = constraints.parse({
      diet: "nonveg",
      allergens: [allergen.toUpperCase()],
    });
    assert(
      !permits(p, {
        veg_type: "veg",
        jain_friendly: true,
        allergens: [allergen],
      }),
    );
  }
  assert.deepEqual(
    constraints.parse({
      allergens: [" Peanuts ", "tree nuts", "tree-nut", "soya", "milk"],
    }).allergens,
    ["peanut", "tree_nut", "tree_nut", "soy", "dairy"],
  );
});
test("distance rounding and parallel preparation", async () => {
  assert.equal(travelMinutes({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }), 267);
  const u = await account();
  await editCart(u, add);
  const cart = await editCart(u, { ...add, dish_id: "D0005" });
  assert.equal(cart.eta_minutes, 30);
  assert.equal(cart.total, 629);
});
test("profile and persistent temporary restrictions cannot be bypassed by looser requests", async () => {
  const u = await account({ diet: "jain", allergens: ["peanut"] });
  await editCart(u, { ...add, dish_id: "D0005", allergens: ["Tree Nuts"] });
  for (const dish_id of ["D0001", "D0002", "D0003", "D0010"]) {
    await unchanged(
      u,
      () => editCart(u, { ...add, dish_id, diet: "nonveg", allergens: [] }),
      /DIET_OR_ALLERGEN/,
    );
  }
  const menu = await search(u, { diet: "nonveg" }, "R001");
  assert(
    "dishes" in menu &&
      menu.dishes.every(
        (d) =>
          d.jain_friendly &&
          d.veg_type === "veg" &&
          !d.allergens.includes("peanut"),
      ),
  );
  await unchanged(
    u,
    () => previewOrder(u, { max_eta_minutes: 29 }),
    /ETA_EXCEEDED/,
  );
});
test("closed, other-city and mixed carts fail without mutation", async () => {
  const u = await account();
  for (const [id, reason] of [
    ["D0301", /CLOSED/],
    ["D0026", /OUTSIDE_CITY/],
  ] as const)
    await unchanged(u, () => editCart(u, { ...add, dish_id: id }), reason);
  await editCart(u, add);
  await unchanged(
    u,
    () => editCart(u, { ...add, dish_id: "D0151" }),
    /SINGLE_RESTAURANT/,
  );
});
test("invalid prices and quantities, exact budget, remembered cap and profile ceiling", async () => {
  const u = await account({ budget: 686 });
  for (const invalid of [
    { quantity: 0 },
    { quantity: -1 },
    { quantity: 1.5 },
    { quantity: 100 },
    { price: 1 },
    { userId: "x" },
  ])
    await unchanged(u, () => editCart(u, { ...add, ...invalid }));
  assert.equal((await editCart(u, { ...add, quantity: 2 })).total, 686);
  await unchanged(u, () => editCart(u, { ...add, budget: 9999 }), /BUDGET/);
  await editCart(u, { op: "clear" });
  await editCart(u, { ...add, budget: 343 });
  await unchanged(u, () => editCart(u, add), /BUDGET/);
  await unchanged(u, () => previewOrder(u, { budget: 342 }), /BUDGET/);
});
test("cart merges lines, swaps atomically, removes and clears with increasing versions", async () => {
  const u = await account();
  const a = await editCart(u, add);
  const b = await editCart(u, add);
  assert.equal(b.items.length, 1);
  assert.equal(b.items[0]?.quantity, 2);
  assert.equal(b.version, a.version + 1);
  const swap = await editCart(u, {
    op: "swap",
    dish_id: "D0001",
    replacement_id: "D0005",
  });
  assert.equal(swap.total, 572);
  await unchanged(u, () =>
    editCart(u, { op: "swap", dish_id: "D0005", replacement_id: "D0026" }),
  );
  await editCart(u, { op: "set", dish_id: "D0005", quantity: 1 });
  await editCart(u, add);
  await unchanged(
    u,
    () =>
      editCart(u, { op: "swap", dish_id: "D0001", replacement_id: "D0005" }),
    /DUPLICATE/,
  );
  assert.equal(
    (await editCart(u, { op: "remove", dish_id: "D0005" })).total,
    343,
  );
  assert.equal((await editCart(u, { op: "clear" })).items.length, 0);
});
test("optimistic versions serialize competing edits and revoke old previews", async () => {
  const { u, p, body } = await ready();
  const results = await Promise.allSettled(
    [1, 2].map(() => editCart(u, { ...add, version: p.version })),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await viewCart(u)).total, 686);
  await unchanged(u, () => placeOrder(u, body), /INVALID_CONFIRMATION/);
});
test("secret digest, mandatory approval, tampering, ownership and expiry", async () => {
  const { u, p, body } = await ready();
  const other = await account();
  const c = await Confirmation.findOne({ userId: u._id }).orFail();
  assert.equal(c.confirmationId, digest(p.confirmation_id));
  assert(!JSON.stringify(c).includes(p.confirmation_id));
  for (const attempt of [
    { confirmed: true },
    { confirmation_id: p.confirmation_id },
    { ...body, confirmed: false },
    approve("a".repeat(43)),
  ])
    await unchanged(u, () => placeOrder(u, attempt));
  await unchanged(other, () => placeOrder(other, body), /INVALID_CONFIRMATION/);
  await unchanged(
    u,
    () => placeOrder(u, body, () => new Date(p.expires_at)),
    /INVALID_CONFIRMATION/,
  );
});
test("profile, address and cart content changes without a price change block checkout", async () => {
  const { u, body } = await ready();
  await User.updateOne({ _id: u._id }, { "address.line": "New address" });
  await unchanged(u, () => placeOrder(u, body), /STALE_CONFIRMATION/);
  const next = await previewOrder(u);
  await User.updateOne({ _id: u._id }, { $inc: { revision: 1 } });
  await unchanged(
    u,
    () => placeOrder(u, approve(next.confirmation_id)),
    /INVALID_CONFIRMATION/,
  );
  const last = await previewOrder(u);
  await Cart.updateOne({ userId: u._id }, { "items.0.dish_id": "D0006" });
  await unchanged(
    u,
    () => placeOrder(u, approve(last.confirmation_id)),
    /STALE_CONFIRMATION/,
  );
});
test("restaurant closure and catalog price changes block checkout", async () => {
  const { u, body } = await ready();
  try {
    await Restaurant.updateOne({ id: "R001" }, { is_open: false });
    await unchanged(u, () => placeOrder(u, body), /CLOSED/);
    await Restaurant.updateOne({ id: "R001" }, { is_open: true });
    await Dish.updateOne({ id: "D0001" }, { price: 344 });
    await unchanged(u, () => placeOrder(u, body), /PRICE_OR_CART_CHANGED/);
  } finally {
    await Restaurant.updateOne({ id: "R001" }, { is_open: true });
    await Dish.updateOne({ id: "D0001" }, { price: 343 });
  }
});
test("₹2,000 needs normal consent, above requires additional acknowledgement", async () => {
  for (const quantity of [20, 21]) {
    const u = await account({ city: "Pune" });
    await editCart(u, { ...add, dish_id: "D0558", quantity });
    const p = await previewOrder(u);
    assert.equal(p.total, quantity * 100);
    assert.equal(p.requires_second_confirmation, quantity === 21);
    const input = approve(p.confirmation_id);
    if (quantity === 21)
      await unchanged(u, () => placeOrder(u, input), /HIGH_VALUE_ACK/);
    const order = await placeOrder(u, {
      ...input,
      big_order_ack: quantity === 21,
    });
    assert.equal(order.total, quantity * 100);
  }
});
test("simultaneous placements commit once, consume once and prevent replay", async () => {
  const { u, body } = await ready();
  const results = await Promise.allSettled(
    Array.from({ length: 6 }, () => placeOrder(u, body)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(await Order.countDocuments({ userId: u._id }), 1);
  assert.equal(
    await Confirmation.countDocuments({ userId: u._id, usedAt: { $ne: null } }),
    1,
  );
  assert.equal((await viewCart(u)).items.length, 0);
  await unchanged(u, () => placeOrder(u, body), /INVALID_CONFIRMATION/);
});
test("real unique index failure rolls back consumption and cart clearing", async () => {
  const { u, p, body } = await ready();
  await Order.create({
    userId: u._id,
    confirmationId: digest(p.confirmation_id),
    cartVersion: 0,
    total: 343,
    restaurant_id: "R001",
    items: [{ dish_id: "D0001", quantity: 1, price: 343 }],
  });
  await unchanged(u, () => placeOrder(u, body), /E11000/);
});

test("persisted deadlines recover after restart, competing ticks emit only legal transitions", async () => {
  const { u, body } = await ready();
  const start = Date.now();
  const order = await placeOrder(u, body, () => new Date(start));
  const saved = await Order.findById(order.order_id).orFail();
  const due = saved.nextAt!.getTime();
  const observed: string[] = [];
  const listen = (e: { order_id: string; status: string }) => {
    if (e.order_id === order.order_id) observed.push(e.status);
  };
  orderEvents.on("status", listen);
  try {
    const first = simulator(() => new Date(due - 1), 1000);
    await first.tick();
    assert.equal((await track(u, order.order_id)).status, "PLACED");
    await Promise.all(
      [1, 2].map(() => simulator(() => new Date(due), 1000).tick()),
    );
    assert.equal((await track(u, order.order_id)).status, "ACCEPTED");
    await simulator(() => new Date(due + 1000), 1000).tick();
    await assert.rejects(cancel(u, order.order_id), /CANNOT_CANCEL/);
    assert.equal((await track(u, order.order_id)).status, "PREPARING");
    const recovery = simulator(() => new Date(due + 3000), 1000);
    await recovery.tick();
    await recovery.tick();
    const done = await track(u, order.order_id);
    assert.deepEqual(observed, [
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);
    assert.deepEqual(
      done.history.map((h) => h.status),
      ["PLACED", ...observed],
    );
    assert.deepEqual(
      done.history.map((h) => h.at.getTime()),
      [start, due, due + 1000, due + 2000, due + 3000],
    );
    await assert.rejects(cancel(u, order.order_id), /CANNOT_CANCEL/);
    assert.equal((await track(u, order.order_id)).status, "DELIVERED");
  } finally {
    orderEvents.off("status", listen);
  }
});
test("only owner can cancel early and cancellation is terminal", async () => {
  for (const accepted of [false, true]) {
    const { u, body } = await ready();
    const other = await account();
    const order = await placeOrder(u, body);
    const due = (
      await Order.findById(order.order_id).orFail()
    ).nextAt!.getTime();
    if (accepted) await simulator(() => new Date(due)).tick();
    await assert.rejects(track(other, order.order_id), /NOT_FOUND/);
    await assert.rejects(cancel(other, order.order_id), /NOT_FOUND/);
    assert.equal(
      (await track(u, order.order_id)).status,
      accepted ? "ACCEPTED" : "PLACED",
    );
    await cancel(u, order.order_id, new Date(due + 1));
    await simulator(() => new Date(due + 1000000)).tick();
    await assert.rejects(cancel(u, order.order_id), /CANNOT_CANCEL/);
    const final = await track(u, order.order_id);
    assert.equal(final.status, "CANCELLED");
    assert.equal(final.history.length, accepted ? 3 : 2);
  }
});
test("HTTP eval bearer through discovery, cart, preview, order, history, tracking and cancellation", async () => {
  const api = base + "/api";
  const issued = await fetch(api + "/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      city: "Bengaluru",
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
    }),
  });
  const { token } = await issued.json();
  async function call(path: string, data?: unknown, status = 200) {
    const response = await fetch(api + path, {
      method: data ? (path === "/cart" ? "PATCH" : "POST") : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
    const json = await response.json();
    assert.equal(response.status, status, json.error);
    return json;
  }
  assert.equal(
    (await call("/restaurants?dish_name=Mysore&limit=2")).synthetic_address,
    true,
  );
  assert.equal(
    (await call("/restaurants/R001/menu?spice_level=0")).restaurant.id,
    "R001",
  );
  await call("/cart", { ...add, quantity: 0 }, 400);
  await call("/cart", add);
  assert.equal((await call("/cart")).total, 343);
  const p = await call("/orders/preview", {});
  await call("/orders", { confirmed: true }, 400);
  assert.equal((await call("/orders")).orders.length, 0);
  const order = await call("/orders", approve(p.confirmation_id));
  assert.equal((await call("/orders")).orders.length, 1);
  assert.equal((await call("/orders/" + order.order_id)).snapshot.total, 343);
  assert.equal(
    (await call("/orders/" + order.order_id + "/cancel", {})).status,
    "CANCELLED",
  );
  assert.equal((await call("/cart")).items.length, 0);
});

test("stored and request allergen exclusions veto each catalog category without writing a line", async () => {
  for (const a of allergens) {
    const dish = await Dish.findOne({ allergens: a }).orFail();
    const r = await Restaurant.findOne({ id: dish.restaurant_id }).orFail();
    const owner = await account({ city: r.city, allergens: [a] });
    await unchanged(
      owner,
      () => editCart(owner, { ...add, dish_id: dish.id }),
      /DIET_OR_ALLERGEN/,
    );
    const temporary = await account({ city: r.city });
    await unchanged(
      temporary,
      () =>
        editCart(temporary, {
          ...add,
          dish_id: dish.id,
          allergens: [a.toUpperCase()],
        }),
      /DIET_OR_ALLERGEN/,
    );
  }
});
test("checkout snapshot remains unchanged after profile, catalog and cart edits", async () => {
  const { u, body } = await ready();
  const original = await placeOrder(u, body);
  try {
    await User.updateOne({ _id: u._id }, { "address.line": "Updated" });
    await Dish.updateOne({ id: "D0001" }, { price: 344 });
    await editCart(u, add);
    const saved = await track(u, original.order_id);
    assert.deepEqual(saved.snapshot, original.snapshot);
    assert.equal(saved.total, 343);
    assert.equal(saved.snapshot.address.line, "Test");
  } finally {
    await Dish.updateOne({ id: "D0001" }, { price: 343 });
  }
});
