import { test } from "node:test";
import assert from "node:assert/strict";
import { extract } from "../src/genie/policy.js";
import { loadDataset } from "../src/dataset.js";
import { account, add, menu, mock, search } from "./genie-fixture.js";

const { dishes } = loadDataset();
const conflictingFilters = {
  min_spice_level: 5,
  spice_level: 4,
  max_spice_level: 5,
};
const purchase = {
  name: "search_restaurants",
  args: { ...search.args, ...conflictingFilters },
  selection: { mode: "preview" as const, quantity: 1 },
};

test("heat negations and mild requests take precedence over individual spicy words", () => {
  for (const text of [
    "not spicy",
    "non-spicy",
    "not at all spicy",
    "no spice",
    "spice-free",
    "spicy nahi",
    "teekha bilkul nahi",
    "तीखा नहीं",
    "तीखी बिल्कुल नहीं",
  ]) {
    const limits = extract(text, { min_spice_level: 5 });
    assert.equal(limits.max_spice_level, 0, text);
    assert.equal(limits.min_spice_level, undefined, text);
  }
  for (const text of [
    "mild",
    "not too spicy",
    "less spicy",
    "kam spicy",
    "कम तीखा",
  ]) {
    assert.equal(extract(text, {}).max_spice_level, 2, text);
  }
  for (const text of [
    "spicy, no peanuts",
    "teekha",
    "तीखा खाना",
    "तीखी सब्जी",
  ]) {
    const limits = extract(text, { max_spice_level: 0 });
    assert.equal(limits.min_spice_level, 4, text);
    assert.equal(limits.max_spice_level, undefined, text);
  }
});

test("an explicit correction replaces only heat and survives unrelated turns", () => {
  const first = extract("spicy veg under ₹400 in 35 minutes, no peanuts", {});
  const next = extract("actually, not spicy", first);
  assert.deepEqual(next, {
    diet: "veg",
    budget: 399,
    max_eta_minutes: 35,
    allergens: ["peanut"],
    max_spice_level: 0,
  });
  assert.equal(extract("make it two", next).max_spice_level, 0);
  assert.equal(extract("less spicy", next).max_spice_level, 0);
});

test("zero heat filters apply before restaurant ranking in all three languages despite model filters", async () => {
  for (const text of [
    "Order a vegetarian dish that is not spicy under ₹500",
    "एक शाकाहारी डिश ऑर्डर करो, तीखा नहीं",
    "Bhai ek veg dish order kar do, spicy nahi, under ₹500",
  ]) {
    const a = await account(500);
    // Explicit orders still request a preview if the provider guessed "suggest".
    mock({ ...purchase, selection: { mode: "suggest", quantity: 1 } });
    const result = await a.send(text);
    assert.equal(result.stage, "AWAITING_CONFIRMATION", text);
    const item = a.state.preview?.items[0];
    assert.equal(dishes.find((d) => d.id === item?.dish_id)?.spice_level, 0);
    assert.equal(a.state.restrictions.max_spice_level, 0);
    assert.equal(a.state.restrictions.min_spice_level, undefined);
    assert.equal(await a.count(), 0);
  }
});

test("a milder Hindi swap replaces the spicy floor, revalidates and still needs approval", async () => {
  const a = await account();
  mock({ ...purchase, args: search.args });
  await a.send("Order spicy vegetarian food, no peanuts");
  const prior = a.state.preview!.items[0]!;
  const replacement = dishes.find(
    (d) =>
      d.restaurant_id === menu.args.restaurant_id &&
      d.veg_type === "veg" &&
      d.spice_level <= 2 &&
      !d.allergens.includes("peanut"),
  )!;
  mock({
    name: "add_to_cart",
    args: {
      op: "swap",
      dish_id: prior.dish_id,
      replacement_id: replacement.id,
    },
  });
  const changed = await a.send("इसे कम तीखा कर दो");
  assert.equal(changed.stage, "AWAITING_CONFIRMATION", changed.code);
  assert.equal(a.state.preview?.items[0]?.dish_id, replacement.id);
  assert.equal(a.state.restrictions.max_spice_level, 2);
  assert.equal(a.state.restrictions.min_spice_level, undefined);
  assert.deepEqual(a.state.restrictions.allergens, ["peanut"]);
  assert.equal(await a.count(), 0);
});

test("a carried heat ceiling blocks an incompatible menu ID even on a later turn", async () => {
  const a = await account();
  mock({ ...purchase, selection: { mode: "suggest", quantity: 1 } });
  await a.send("Suggest something not spicy");
  const hot = dishes.find(
    (d) =>
      d.restaurant_id === menu.args.restaurant_id &&
      d.veg_type === "veg" &&
      d.spice_level >= 4,
  )!;
  mock(
    search,
    { ...menu, args: { ...menu.args, ...conflictingFilters } },
    add(hot.id),
  );
  const result = await a.send("Add another option");
  assert.equal(result.code, "UNVERIFIED_DISH");
  assert.equal(a.state.cart?.items.length, 0);
  assert.equal(await a.count(), 0);
});

test("contradictory heat asks one question without editing or preserving checkout permission", async () => {
  const a = await account();
  mock({ ...purchase, args: search.args });
  await a.send("Order spicy food");
  assert(a.state.preview);
  const version = a.state.cart?.version;
  mock();
  const turn = await a.send("Make it spicy and mild");
  assert.equal(
    turn.events.filter((e) => e.type === "clarification_required").length,
    1,
  );
  assert.equal(a.state.restrictions.min_spice_level, 4);
  assert.equal(a.state.preview, undefined);
  assert.equal(a.state.cart?.version, version);
  await a.send("yes");
  assert.equal(await a.count(), 0);
});
