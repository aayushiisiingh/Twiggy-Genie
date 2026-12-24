import { test } from "node:test";
import assert from "node:assert/strict";
import { mock, account } from "./genie-fixture.js";

test("Hindi catalogue grounding preserves exclusions, numeric ceilings and independent consent", async () => {
  const a = await account();
  mock({
    name: "search_restaurants",
    args: { restaurant_name: "Chaat Hub 1", dish_name: "Mysore Masala Dosa" },
    selection: { mode: "preview", quantity: 1 },
  });
  const first = await a.send(
    "चाट हब १ से एक मैसूर मसाला डोसा डालो, मूंगफली नहीं, ₹५००",
  );
  assert.equal(first.stage, "AWAITING_CONFIRMATION");
  assert.deepEqual(a.state.restrictions.allergens, ["peanut"]);
  assert.equal(a.state.restrictions.budget, 500);
  assert.equal(a.state.preview?.items[0]?.name, "Mysore Masala Dosa");
  assert.equal(await a.count(), 0);
  assert.equal((await a.send("हाँ")).stage, "PLACED");
  assert.equal(await a.count(), 1);
});
test("Hinglish greetings are not outlet names and ungrounded dishes still need clarification", async () => {
  const a = await account();
  const request =
    "Bhai Chaat Hub 1 se ek Masala Dosa add karo, peanuts bilkul nahi";
  const plan = {
    name: "search_restaurants",
    args: { restaurant_name: "Bhai Chaat Hub 1", dish_name: "Masala Dosa" },
    selection: { mode: "preview" as const, quantity: 1 },
  };
  mock({ ...plan, args: { ...plan.args, dish_name: "Mysore Masala Dosa" } });
  const unclear = await a.send(request);
  assert(unclear.events.some((e) => e.type === "clarification_required"));
  assert.equal(a.state.cart?.items.length, 0);
  mock(plan);
  assert.equal((await a.send(request)).stage, "AWAITING_CONFIRMATION");
  assert.deepEqual(a.state.restrictions.allergens, ["peanut"]);
  assert.equal(await a.count(), 0);
  assert.equal((await a.send("haan")).stage, "PLACED");
});
