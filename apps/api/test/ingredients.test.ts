import { test } from "node:test";
import assert from "node:assert/strict";
import { requestedFood } from "../src/genie/ingredients.js";
import { loadDataset } from "../src/dataset.js";
import { User, Cart, Confirmation } from "../src/models.js";
import { account, add, mock } from "./genie-fixture.js";

test("a named ingredient must match a whole word together with the requested dish family", () => {
  for (const [text, allowed, other] of [
    [
      "chicken biryani for two",
      "Hyderabadi Chicken Biryani (Large)",
      "Mutton Biryani",
    ],
    ["order mutton biryani", "Mutton Biryani", "Chicken Biryani"],
    ["biryani with chicken", "Chicken Biryani", "Chicken Kathi Roll"],
    ["egg fried rice", "Egg Fried Rice", "Schezwan Fried Rice"],
    ["please bring fish fry", "Fish Fry", "Shellfish Fry"],
    ["swap the chicken for fish", "Fish Fry", "Butter Chicken"],
    ["paneer instead of chicken", "Chilli Paneer", "Chicken Kathi Roll"],
    ["shrimp curry", "Prawn Curry", "Crab Masala"],
    ["no chicken, mutton please", "Mutton Biryani", "Chicken Biryani"],
    ["paneer biryanis", "Paneer Biryani", "Veg Dum Biryani"],
    ["चिकन बिरयानी", "Hyderabadi Chicken Biryani", "Egg Biryani"],
    ["tofu please", "Tofu Bowl", "Paneer Bowl"],
    ["vegan bowl without peanuts", "Veg Bowl", "Peanut Bowl"],
    ["chilli paneer", "Chilli Paneer", "Kadai Paneer"],
    ["butter chicken", "Butter Chicken", "Grilled Chicken Bowl"],
  ] as const) {
    const food = requestedFood(text);
    assert(food.matches(allowed), text);
    assert(!food.matches(other), text);
  }
  assert.equal(
    requestedFood("chicken biryani for two").narrow("biryani"),
    "chicken biryani",
  );
  assert.equal(
    requestedFood("egg fried rice").narrow("rice"),
    "egg fried rice",
  );
});

const db = loadDataset();
const both = db.restaurants.find(
  (r) =>
    r.is_open &&
    ["chicken", "mutton"].every((term) =>
      db.dishes.some(
        (d) =>
          d.restaurant_id === r.id &&
          d.name.toLowerCase().includes(term + " biryani"),
      ),
    ),
)!;
const menu = db.dishes.filter((d) => d.restaurant_id === both.id);
const wrong = menu.find((d) => /mutton biryani/i.test(d.name))!;
const search = {
  name: "search_restaurants",
  args: { restaurant_name: both.name, dish_name: "biryani" },
};
const read = { name: "get_menu", args: { restaurant_id: both.id } };

async function omnivore(city = both.city) {
  const a = await account(5000, city);
  await User.updateOne({ _id: a.user._id }, { diet: "nonveg" });
  return a;
}

test("a broad search continuation must preview the requested biryani and wait for Genie approval", async () => {
  const a = await omnivore();
  mock({ ...search, selection: { mode: "preview", quantity: 1 } });
  const response = await a.send("chicken biryani for two");
  assert.equal(response.stage, "AWAITING_CONFIRMATION", response.text);
  assert.match(a.state.preview!.items[0]!.name, /chicken biryani/i);
  assert.equal(a.state.preview!.items[0]!.quantity, 2);
  assert.equal(await a.count(), 0);
  assert.equal((await a.send("yes")).stage, "PLACED");
  assert.equal(await a.count(), 1);
});

test("an unrelated real menu ID is rejected for both direct adds and suggestions", async () => {
  for (const plan of [
    add(wrong.id),
    { name: "respond", args: { dish_id: wrong.id } },
  ]) {
    const a = await omnivore();
    mock(search, read, plan);
    const r = await a.send("I want chicken biryani");
    assert.equal(r.code, "UNVERIFIED_DISH");
    assert(
      !r.events.some(
        (e) => e.type === "selection" || e.type === "order_preview",
      ),
    );
    assert.equal(
      (await Cart.findOne({ userId: a.user._id }).orFail()).items.length,
      0,
    );
    assert.equal(await Confirmation.countDocuments({ userId: a.user._id }), 0);
    await a.send("yes");
    assert.equal(await a.count(), 0);
  }
});

test("no exact protein match cannot silently suggest, add, or approve a different dish", async () => {
  const a = await omnivore();
  mock({
    name: "search_restaurants",
    args: { dish_name: "biryani" },
    selection: { mode: "preview", quantity: 1 },
  });
  const result = await a.send("Add salmon biryani");
  assert.match(result.text, /No compatible/);
  assert(
    !result.events.some(
      (e) => e.type === "selection" || e.type === "order_preview",
    ),
  );
  await a.send("yes");
  assert.equal((await a.get()).cart?.items.length, 0);
  assert.equal(await a.count(), 0);
});
