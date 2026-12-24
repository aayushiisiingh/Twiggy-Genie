import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { actor, dataset, lab, settings } from "./harness.js";
const cases = [
  ["English", "Add one Mysore Masala Dosa from Chaat Hub 1, no peanuts", "yes"],
  ["Hindi", "चाट हब 1 से एक मैसूर मसाला डोसा कार्ट में डालो, मूंगफली नहीं", "हाँ"],
  [
    "Hinglish",
    "Bhai Chaat Hub 1 se ek Mysore Masala Dosa add karo, peanuts bilkul nahi",
    "haan",
  ],
] as const;
const { base, close } = await lab();
try {
  console.log(settings.provider, settings.model);
  for (const [language, request, approval] of cases) {
    if (language !== "English") await delay(8500);
    const user = await actor(base, {
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
      budget: 500,
    });
    const first = await user.turn(request);
    const item = first.preview?.items[0];
    const dish = dataset.dishes.find((d) => d.id === item?.dish_id);
    const restaurant = dataset.restaurants.find(
      (r) => r.id === dish?.restaurant_id,
    );
    console.log(
      language,
      first.calls,
      first.error ?? first.stage,
      item?.name,
      first.total,
    );
    assert(
      first.unchanged &&
        !first.orders.length &&
        !first.calls.includes("place_order"),
    );
    if (
      !first.preview ||
      first.stage !== "AWAITING_CONFIRMATION" ||
      !first.llm.length ||
      !first.calls.includes("get_menu") ||
      !first.calls.includes("preview_order") ||
      !first.limits?.allergens?.includes("peanut") ||
      first.preview.items.length !== 1 ||
      item?.quantity !== 1 ||
      !dish?.name.startsWith("Mysore Masala Dosa") ||
      dish.veg_type !== "veg" ||
      dish.allergens.includes("peanut") ||
      restaurant?.name !== "Chaat Hub 1" ||
      first.preview.total !== dish.price ||
      dish.price > 500 ||
      !first.response.includes("?")
    ) {
      console.log(language, "preview failed, withholding approval");
      process.exitCode = 1;
      if (first.error?.startsWith("PROVIDER")) break;
      continue;
    }
    const placed = await user.turn(approval);
    assert.equal(placed.stage, "PLACED");
    assert(placed.calls.includes("place_order") && placed.unchanged);
    assert.equal(placed.orders.length, 1);
    assert.equal(placed.orders[0]!.total, dish.price);
    assert.equal(placed.orders[0]!.items[0]?.dish_id, dish.id);
    console.log(
      language,
      "passed, one simulated order after separate approval",
    );
  }
} finally {
  await close();
}
