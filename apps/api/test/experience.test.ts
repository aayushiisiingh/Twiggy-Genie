import test from "node:test";
import assert from "node:assert/strict";
import { base } from "./fixture.js";
import { account, prepare, http } from "./genie-fixture.js";
import { Order, User, Restaurant, Dish } from "../src/models.js";
import { orderEvents, simulator, cancel } from "../src/orders.js";
import { mealAt, picks } from "../src/picks.js";
import { config } from "../src/config.js";
import { setTimeout as delay } from "node:timers/promises";

async function placed() {
  const owner = await account();
  await prepare(owner);
  assert.equal((await owner.send("yes")).stage, "PLACED");
  const order = await Order.findOne({ userId: owner.user._id }).orFail();
  return { owner, order, path: "orders/" + order._id + "/events" };
}
async function subscribe(cookie: string, path: string) {
  const c = new AbortController();
  const res = await fetch(base + "/api/" + path, {
    headers: { Cookie: cookie },
    signal: AbortSignal.any([c.signal, AbortSignal.timeout(8000)]),
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type")!, /text\/event-stream/);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  return {
    close: () => c.abort(),
    async next() {
      while (!buffer.includes("\n\n")) {
        const { value, done } = await reader.read();
        assert(!done);
        buffer += value;
      }
      const end = buffer.indexOf("\n\n"),
        message = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      return JSON.parse(message.split("data: ")[1]!);
    },
  };
}
test("order SSE verifies the session and owner, recovers persisted state and cleans up", async () => {
  const { owner, order, path } = await placed(),
    other = await account();
  assert.equal((await fetch(base + "/api/" + path)).status, 401);
  assert.equal((await http(other.cookie, path)).status, 404);
  const stream = await subscribe(owner.cookie, path);
  const first = await stream.next();
  assert.deepEqual(Object.keys(first).sort(), [
    "history",
    "order_id",
    "status",
  ]);
  assert.equal(first.status, "PLACED");
  let clock = order.nextAt!.getTime();
  const worker = simulator(() => new Date(clock));
  await worker.tick();
  assert.equal((await stream.next()).status, "ACCEPTED");
  stream.close();
  await delay(40);
  assert.equal(orderEvents.listenerCount("order:" + order._id), 0);
  clock += config.ORDER_STEP_MS;
  await worker.tick();
  const resumed = await subscribe(owner.cookie, path);
  assert.equal((await resumed.next()).status, "PREPARING");
  clock += config.ORDER_STEP_MS * 2;
  await worker.tick();
  let last = await resumed.next();
  if (last.status === "OUT_FOR_DELIVERY") last = await resumed.next();
  assert.equal(last.status, "DELIVERED");
  assert.equal(last.history.length, 5);
  resumed.close();
});
test("cancellation reaches only the owned status channel", async () => {
  const { owner, order, path } = await placed();
  const stream = await subscribe(owner.cookie, path);
  assert.equal((await stream.next()).status, "PLACED");
  await cancel(owner.user, String(order._id));
  assert.equal((await stream.next()).status, "CANCELLED");
  stream.close();
});
test("meal periods use India time even on a UTC host", () => {
  assert.deepEqual(
    [2, 7, 11, 15].map((h) => mealAt(new Date(Date.UTC(2026, 1, 1, h)))),
    ["Breakfast", "Lunch", "Evening snack", "Dinner"],
  );
});
test("delivered dish memory is isolated, repriced and rechecked before reorder", async () => {
  const { owner, order } = await placed(),
    other = await account();
  await owner.send("Where is my order?");
  assert.equal((await picks(owner.user)).usual, undefined);
  await simulator(
    () => new Date(order.nextAt!.getTime() + config.ORDER_STEP_MS * 4),
  ).tick();
  assert.equal((await picks(other.user)).usual, undefined);
  assert.equal((await picks(other.user)).preferred, undefined);
  const { usual, version, preferred } = await picks(owner.user);
  assert(usual);
  assert.equal(preferred?.restaurant.cuisine, usual.restaurant.cuisine);
  const body = { version, price: usual.dish.price, dish_id: usual.dish.id };
  const send = () => http(owner.cookie, "picks", body);
  try {
    await Dish.updateOne({ id: body.dish_id }, { price: body.price + 1 });
    assert.equal((await send()).status, 409);
    await Dish.updateOne({ id: body.dish_id }, { price: body.price });
    await Restaurant.updateOne({ id: usual.restaurant.id }, { is_open: false });
    assert.equal((await send()).status, 409);
    await Restaurant.updateOne({ id: usual.restaurant.id }, { is_open: true });
    await User.updateOne({ _id: owner.user._id }, { budget: 1 });
    assert.equal((await send()).status, 409);
    await User.updateOne({ _id: owner.user._id }, { budget: 5000 });
    await Dish.updateOne({ id: body.dish_id }, { allergens: ["peanut"] });
    await User.updateOne({ _id: owner.user._id }, { allergens: ["peanut"] });
    assert.equal((await send()).status, 409);
    await User.updateOne({ _id: owner.user._id }, { allergens: [] });
    assert.equal((await send()).status, 200);
    assert.equal((await send()).status, 409);
    assert.equal(await owner.count(), 1);
  } finally {
    await Restaurant.updateOne({ id: usual.restaurant.id }, { is_open: true });
    await Dish.updateOne(
      { id: body.dish_id },
      { price: body.price, allergens: usual.dish.allergens },
    );
  }
});
test("external token rotation and revocation preserve the web session", async () => {
  const a = await account();
  const generate = async () =>
    (await (await http(a.cookie, "auth/mcp-token", {})).json()).token;
  const access = async (token: string) =>
    (
      await fetch(base + "/api/cart", {
        headers: { Authorization: "Bearer " + token },
      })
    ).status;
  const first = await generate(),
    second = await generate();
  assert.equal(await access(first), 401);
  assert.equal(await access(second), 200);
  const revoked = await fetch(base + "/api/auth/mcp-token", {
    method: "DELETE",
    headers: { Cookie: a.cookie, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(revoked.status, 204);
  assert.equal(await access(second), 401);
  assert.equal((await http(a.cookie, "auth/session")).status, 200);
});

test("Indian meal boundaries return eligible, period-specific dishes from the seeded catalogue", async () => {
  const user = (await account(500)).user;
  user.allergens = ["peanut"];
  const periods = [
    ["05:00", "Breakfast", /idli|dosa|poha|upma|paratha|toast|vada/i],
    ["11:00", "Lunch", /rice|thali|biryani|dal|rajma|roti/i],
    [
      "16:00",
      "Evening snack",
      /chaat|momo|samosa|roll|sandwich|pani puri|tikki/i,
    ],
    ["19:00", "Dinner", /paneer|noodle|pizza|curry|korma|tikka|kebab/i],
  ] as const;
  for (const [start, label, match] of periods) {
    const now = new Date("2026-12-24T" + start + ":00+05:30");
    assert.notEqual(mealAt(new Date(now.getTime() - 1)), label);
    const result = await picks(user, now);
    assert.equal(result.meal, label);
    assert(result.timed.length > 0 && result.timed.length <= 3, label);
    for (const { dish, restaurant } of result.timed) {
      assert.match(dish.name, match);
      assert(restaurant.is_open && restaurant.city === user.city);
      assert.equal(dish.veg_type, "veg");
      assert(!dish.allergens.includes("peanut") && dish.price <= 500);
    }
  }
});
