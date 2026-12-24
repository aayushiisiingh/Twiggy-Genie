import { z } from "zod";
import { type Identity } from "./ownership.js";
import { Order, Conversation, Restaurant } from "./models.js";
import { viewCart, editCart } from "./checkout.js";
import { eligibleMenu } from "./discovery.js";
import { merge, reject } from "./safety.js";

export function mealAt(date: Date) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(date),
  );
  if (hour >= 5 && hour < 11) return "Breakfast";
  if (hour >= 11 && hour < 16) return "Lunch";
  if (hour >= 16 && hour < 19) return "Evening snack";
  return "Dinner";
}
const tastes = {
  Breakfast: /idli|dosa|poha|upma|paratha|toast|vada/i,
  Lunch: /rice|thali|biryani|dal|rajma|roti/i,
  "Evening snack": /chaat|momo|samosa|roll|sandwich|pani puri|tikki/i,
  Dinner: /paneer|noodle|pizza|curry|korma|tikka|kebab/i,
};
export async function picks(user: Identity, now = new Date()) {
  const meal = mealAt(now);
  const [orders, thread, cart] = await Promise.all([
    Order.find({ userId: user._id, status: "DELIVERED" })
      .sort({ createdAt: -1 })
      .limit(20)
      .select("items restaurant_id")
      .lean(),
    Conversation.findOne({ userId: user._id }).select("restrictions").lean(),
    viewCart(user),
  ]);
  const active = thread?.restrictions ?? {};
  const limits = merge(
    "restrictions" in cart ? cart.restrictions : undefined,
    active,
  );
  const cap = Math.min(user.budget ?? Infinity, limits.budget ?? Infinity);
  const pool =
    cart.total == null
      ? []
      : (
          await eligibleMenu(user, {
            ...limits,
            is_open: true,
            min_spice_level: active.min_spice_level ?? undefined,
          })
        ).filter(
          ({ dish }) =>
            (!cart.restaurant_id ||
              cart.restaurant_id === dish.restaurant_id) &&
            dish.price + cart.total! <= cap &&
            dish.spice_level <= (active.max_spice_level ?? 5),
        );
  const counts = new Map<string, number>();
  for (const order of orders)
    for (const line of order.items)
      counts.set(line.dish_id, (counts.get(line.dish_id) ?? 0) + 1);
  const usual = pool
    .filter((p) => counts.has(p.dish.id))
    .sort((a, b) => counts.get(b.dish.id)! - counts.get(a.dish.id)!)[0];
  // Rank cuisines by number of delivered orders. Never use an old line as a quote.
  const cuisines = new Map<string, number>();
  if (orders.length) {
    const rows = await Restaurant.find({
      id: { $in: orders.map((o) => o.restaurant_id) },
    })
      .select("id cuisine")
      .lean();
    for (const order of orders) {
      const cuisine = rows.find((r) => r.id === order.restaurant_id)?.cuisine;
      if (cuisine) cuisines.set(cuisine, (cuisines.get(cuisine) ?? 0) + 1);
    }
  }
  const preferred = pool
    .filter((p) => !counts.has(p.dish.id) && cuisines.has(p.restaurant.cuisine))
    .sort(
      (a, b) =>
        cuisines.get(b.restaurant.cuisine)! -
        cuisines.get(a.restaurant.cuisine)!,
    )[0];
  const timed = pool
    .filter(
      (p) => p !== usual && p !== preferred && tastes[meal].test(p.dish.name),
    )
    .slice(0, 3);
  return { meal, usual, preferred, timed, limits, version: cart.version };
}
const selection = z.strictObject({
  dish_id: z.string().regex(/^D\d{4}$/),
  price: z.int().positive(),
  version: z.int().nonnegative(),
});
export async function addPick(user: Identity, input: unknown) {
  const request = selection.parse(input);
  const { usual, preferred, timed, limits, version } = await picks(user);
  if (
    version !== request.version ||
    ![usual, preferred, ...timed].some(
      (p) => p?.dish.id === request.dish_id && p.dish.price === request.price,
    )
  )
    reject("PRICE_OR_CART_CHANGED");
  return editCart(
    user,
    { op: "add", dish_id: request.dish_id, version, ...limits },
    undefined,
    request.price,
  );
}
