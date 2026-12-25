import { discovery, restaurantId } from "@twiggy/shared";
import { Restaurant, Dish } from "./models.js";
import type { Identity } from "./ownership.js";
import {
  policy,
  permits,
  destination,
  reject,
  travelMinutes,
} from "./safety.js";

const matches = (text: string, term?: string) =>
  !term || text.toLowerCase().includes(term.toLowerCase());
async function candidatesFor(user: Identity, input: unknown, id?: string) {
  const q = discovery.parse(input);
  if (q.city && q.city !== user.city) reject("OUTSIDE_CITY", 403);
  const p = policy(user, q);
  const address = destination(user);
  const rows = await Restaurant.find(
    { city: user.city, ...(id ? { id: restaurantId.parse(id) } : {}) },
    {
      _id: 0,
      id: 1,
      name: 1,
      city: 1,
      cuisine: 1,
      lat: 1,
      lng: 1,
      rating: 1,
      open_hours: 1,
      is_open: 1,
      price_band: 1,
    },
  ).lean();
  if (id && !rows.length) reject("NOT_FOUND", 404);
  const dishes = await Dish.find(
    { restaurant_id: { $in: rows.map((r) => r.id) } },
    {
      _id: 0,
      id: 1,
      restaurant_id: 1,
      name: 1,
      veg_type: 1,
      jain_friendly: 1,
      spice_level: 1,
      allergens: 1,
      price: 1,
      prep_minutes: 1,
      rating: 1,
    },
  ).lean();
  const menus = Object.groupBy(dishes, (d) => d.restaurant_id);
  const candidates = rows
    .flatMap((r) => {
      if (q.is_open !== undefined && r.is_open !== q.is_open) return [];
      const travel = travelMinutes(r, address);
      const eligible = (menus[r.id] ?? [])
        .filter(
          (d) =>
            permits(p, d) &&
            d.price <=
              Math.min(p.budget ?? Infinity, q.max_price ?? Infinity) &&
            d.prep_minutes + travel <= (p.max_eta_minutes ?? Infinity) &&
            (!q.jain_friendly || (d.jain_friendly && d.veg_type === "veg")),
        )
        .map((d) => ({ ...d, eta_minutes: d.prep_minutes + travel }))
        .sort(
          (a, b) =>
            b.rating - a.rating ||
            a.price - b.price ||
            a.id.localeCompare(b.id),
        );
      if (!eligible.length) return [];
      const matched =
        matches(r.name, q.restaurant_name) &&
        matches(r.cuisine, q.cuisine) &&
        r.rating >= (q.min_restaurant_rating ?? 0)
          ? eligible.filter(
              (d) =>
                matches(d.name, q.dish_name) &&
                (matches(d.name, q.query) ||
                  matches(r.name, q.query) ||
                  matches(r.cuisine, q.query)) &&
                d.rating >= (q.min_dish_rating ?? 0) &&
                (q.spice_level === undefined ||
                  q.spice_level === d.spice_level) &&
                d.spice_level >= (q.min_spice_level ?? 0) &&
                d.spice_level <= (q.max_spice_level ?? 5),
            )
          : [];
      return [{ restaurant: r, eligible, matched }];
    })
    .sort(
      (a, b) =>
        b.restaurant.rating - a.restaurant.rating ||
        a.restaurant.id.localeCompare(b.restaurant.id),
    );
  return { q, rows, candidates };
}
export async function eligibleMenu(user: Identity, input: unknown) {
  return (await candidatesFor(user, input)).candidates.flatMap(
    ({ restaurant, matched }) => matched.map((dish) => ({ restaurant, dish })),
  );
}
export async function search(user: Identity, input: unknown, id?: string) {
  const { q, rows, candidates } = await candidatesFor(user, input, id);
  const hits = candidates.filter((c) => c.matched.length);
  const total = id ? (hits[0]?.matched.length ?? 0) : hits.length;
  const offset = (q.page - 1) * q.limit;
  const common = {
    total,
    page: q.page,
    limit: q.limit,
    synthetic_address: user.syntheticAddress,
    reason: total
      ? offset >= total
        ? "PAGE_OUT_OF_RANGE"
        : null
      : !candidates.length
        ? "NO_COMPATIBLE_DISH"
        : "NO_PREFERENCE_MATCH",
    alternatives: total
      ? []
      : candidates
          .filter((c) => c.restaurant.is_open)
          .slice(0, 3)
          .map((c) => ({
            restaurant_id: c.restaurant.id,
            dish: c.eligible[0],
            relaxed: "name, cuisine, rating and spice only",
          })),
  };
  if (id)
    return {
      ...common,
      restaurant: rows[0],
      dishes: (hits[0]?.matched ?? []).slice(offset, offset + q.limit),
    };
  return {
    ...common,
    restaurants: hits.slice(offset, offset + q.limit).map((c) => ({
      ...c.restaurant,
      match: c.matched[0],
      matching_count: c.matched.length,
    })),
  };
}
