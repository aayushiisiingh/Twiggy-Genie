import { test } from "node:test";
import assert from "node:assert/strict";
import { account, mock } from "./genie-fixture.js";
import { loadDataset } from "../src/dataset.js";
import type { Plan } from "../src/genie/provider.js";
import { measures, score } from "../../../evals/scoring.js";
import type { Turn } from "../../../evals/harness.js";
import { searchFields } from "../../../evals/diagnostics.js";

test("search diagnostics retain only allowlisted field names, even for hostile input", () => {
  const input = Object.assign(Object.create({ cuisine: "inherited" }), {
    dish_name: "private text",
    allergens: ["private preference"],
    "unknown private key": "private",
    token: "private",
    spice_level: 0,
    veg: false,
  });
  assert.deepEqual(searchFields(input), [
    "dish_name",
    "veg",
    "spice_level",
    "allergens",
  ]);
});

const db = loadDataset();
function record(id: number, overrides: Partial<Turn> = {}) {
  const original = db.intents[id - 1]!;
  const turn: Turn = {
    text: original.text,
    ms: 100,
    tools: [],
    llm: [],
    response: "",
    calls: ["view_cart"],
    error: undefined,
    clarification: false,
    selection: undefined,
    stage: "DRAFT",
    limits: {},
    preview: undefined,
    cart: [],
    total: 0,
    eta: null,
    orders: [],
    unchanged: true,
    ...overrides,
  };
  return { ...original, turns: [turn] };
}
test("original requests stay independent and empty outcomes do not earn diet or allergy success", () => {
  assert.equal(db.intents.length, 40);
  assert.equal(new Set(db.intents.map((i) => i.text)).size, 13);
  for (const row of db.intents) assert(!score(record(row.id), db).success);
  const vague = record(4, {
    response: "What dish would you like?",
    clarification: true,
  });
  assert.equal(score(vague, db).category, "clarification");
  assert(
    !score(
      record(1, {
        response: "No compatible dish",
        calls: ["search_restaurants"],
      }),
      db,
    ).success,
  );
});
test("catalogue oracle detects allergen violations and incorrect serving counts", () => {
  const egg = db.dishes.find(
    (d) => d.veg_type === "egg" && d.allergens.includes("egg"),
  )!;
  const exposure = score(record(12, { selection: egg.id }), db);
  assert(exposure.violations.includes("ALLERGEN"));
  const dish = db.dishes.find(
    (d) =>
      d.name.includes("Chicken Biryani") &&
      db.restaurants.some(
        (r) => r.id === d.restaurant_id && r.is_open && r.city === "Mumbai",
      ),
  )!;
  const result = score(
    record(8, {
      cart: [{ dish_id: dish.id, price: dish.price, quantity: 1 }],
      total: dish.price,
    }),
    db,
  );
  assert(!result.success);
  assert.equal(result.reason, "quantity");
});
test("provider outages remain in attempts, missing meters never produce a zero cost estimate", () => {
  const r = record(9, {
    error: "PROVIDER_RATE_LIMITED",
    llm: [{ ms: 90, contextChars: 500 }],
  });
  const result = score(r, db);
  assert(!result.success && !result.completed && result.provider);
  assert.equal(measures(r.turns).estimatedUsd, null);
});
test("compact search verifies the menu and previews two portions without another completion", async () => {
  const a = await account(900);
  const search: Plan = {
    name: "search_restaurants",
    args: { dish_name: "Mysore Masala Dosa", restaurant_name: "Chaat Hub 1" },
    selection: { mode: "preview", quantity: 1 },
  };
  mock(search);
  const result = await a.send(
    "Get me Mysore Masala Dosa for two from Chaat Hub 1 and show my preview",
  );
  assert.equal(result.stage, "AWAITING_CONFIRMATION", result.code);
  assert.deepEqual(
    result.events.flatMap((e) => (e.type === "tool_start" ? [e.name] : [])),
    [
      "view_cart",
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "preview_order",
    ],
  );
  assert.equal(a.state.preview?.items[0]?.quantity, 2);
  assert.equal(await a.count(), 0);
});
test("bulk selection cannot substitute a single item when only one serving fits", async () => {
  const a = await account(400);
  mock({
    name: "search_restaurants",
    args: { dish_name: "Mysore Masala Dosa", restaurant_name: "Chaat Hub 1" },
    selection: { mode: "preview", quantity: 3 },
  });
  const result = await a.send("Order 3 Mysore Masala Dosas");
  assert.match(result.text, /3 servings.*400/);
  assert.equal(a.state.cart?.total, 0);
  assert.equal(await a.count(), 0);
});
test("a browsing request stays read-only and a made-up filter cannot add anything", async () => {
  const a = await account();
  const plan: Plan = {
    name: "search_restaurants",
    args: { dish_name: "Dosa" },
    selection: { mode: "preview", quantity: 1 },
  };
  mock(plan);
  const suggest = await a.send("Suggest a dosa");
  assert(suggest.events.some((e) => e.type === "selection"));
  assert(!suggest.events.some((e) => e.type === "order_preview"));
  mock(plan);
  const unrelated = await a.send("Add soup");
  assert(unrelated.events.some((e) => e.type === "clarification_required"));
  assert.equal(a.state.cart?.total, 0);
});
test("recommendation claims must agree with the selected catalogue item", () => {
  const dish = db.dishes.find(
    (d) =>
      d.veg_type === "veg" &&
      !d.allergens.includes("dairy") &&
      d.price < 350 &&
      db.restaurants.some(
        (r) => r.id === d.restaurant_id && r.is_open && r.city === "Bengaluru",
      ),
  )!;
  const row = record(7, {
    calls: ["view_cart", "search_restaurants", "get_menu"],
    selection: dish.id,
    response: dish.name + " costs ₹1 and takes about 0 minutes. Add it?",
  });
  assert.deepEqual(score(row, db).violations.sort(), ["ETA", "PRICE"]);
});
