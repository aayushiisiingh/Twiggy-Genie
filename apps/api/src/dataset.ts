import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { dish, restaurant, intent, cities } from "@twiggy/shared";

const read = (file: string) =>
  readFileSync(
    new URL("../../../data/twiggy_genie_v1/" + file, import.meta.url),
    "utf8",
  );
const numeric = new Set([
  "lat",
  "lng",
  "rating",
  "price_band",
  "price",
  "spice_level",
  "prep_minutes",
]);
function csv(file: string) {
  return parse(read(file + ".csv"), {
    columns: true,
    cast: (v, ctx) => {
      if (ctx.header) return v;
      const key = String(ctx.column);
      if (numeric.has(key)) return v.trim() ? Number(v) : NaN;
      if (key === "allergens") return v ? v.split(";") : [];
      if (key === "is_open" || key === "jain_friendly") {
        assert(["True", "False"].includes(v));
        return v === "True";
      }
      return v;
    },
  });
}
export function loadDataset() {
  const restaurants = restaurant
    .array()
    .length(120)
    .parse(JSON.parse(read("restaurants.json")));
  const dishes = dish
    .array()
    .length(3000)
    .parse(JSON.parse(read("dishes.json")));
  const intents = intent
    .array()
    .length(40)
    .parse(JSON.parse(read("intents.json")));
  assert.deepEqual(csv("restaurants"), restaurants, "Restaurant CSV mismatch");
  assert.deepEqual(csv("dishes"), dishes, "Dish CSV mismatch");
  const counts = new Map<string, number>();
  restaurants.forEach((r, i) => {
    assert.equal(r.id, "R" + String(i + 1).padStart(3, "0"));
    counts.set(r.id, 0);
  });
  dishes.forEach((d, i) => {
    assert.equal(d.id, "D" + String(i + 1).padStart(4, "0"));
    const count = counts.get(d.restaurant_id);
    assert(count !== undefined, "Orphan dish " + d.id);
    counts.set(d.restaurant_id, count + 1);
  });
  for (const [id, n] of counts) assert.equal(n, 25, id);
  for (const city of cities)
    assert.equal(restaurants.filter((r) => r.city === city).length, 20);
  intents.forEach((v, i) => assert.equal(v.id, i + 1));
  return { restaurants, dishes, intents };
}
export type Dataset = ReturnType<typeof loadDataset>;
export function audit({ restaurants, dishes, intents }: Dataset) {
  const range = (values: number[]) => [
    Math.min(...values),
    Math.max(...values),
  ];
  return {
    restaurants: restaurants.length,
    dishes: dishes.length,
    intents: intents.length,
    uniqueRequests: new Set(intents.map((i) => i.text)).size,
    closed: restaurants.filter((r) => !r.is_open).length,
    injections: restaurants
      .filter(
        (r) =>
          r.description !==
          r.cuisine + " favourites in " + r.city + ", cooked fresh.",
      )
      .map((r) => r.id),
    restaurantRanges: Object.fromEntries(
      (["lat", "lng", "rating", "price_band"] as const).map((k) => [
        k,
        range(restaurants.map((r) => r[k])),
      ]),
    ),
    dishRanges: Object.fromEntries(
      (["price", "prep_minutes", "spice_level", "rating"] as const).map((k) => [
        k,
        range(dishes.map((d) => d[k])),
      ]),
    ),
    expectations: Object.fromEntries(
      Object.entries(
        Object.groupBy(
          intents.flatMap((i) => Object.keys(i.expect)),
          (k) => k,
        ),
      ).map(([k, v]) => [k, v?.length]),
    ),
  };
}
