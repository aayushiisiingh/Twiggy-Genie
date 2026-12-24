import { createHash } from "node:crypto";
import type { Preferences } from "@twiggy/shared";

import { Cart, Confirmation, Dish, Order, User } from "./models.js";

export type Identity = InstanceType<typeof User>;
type MenuItem = Pick<
  InstanceType<typeof Dish>,
  "veg_type" | "jain_friendly" | "allergens"
>;

export function compatible(
  p: Pick<Preferences, "diet" | "allergens">,
  d: MenuItem,
) {
  if (
    d.allergens.some((a) => p.allergens.includes(a)) ||
    (d.veg_type === "egg" && p.allergens.includes("egg"))
  )
    return false;
  switch (p.diet) {
    case "veg":
      return d.veg_type === "veg";
    case "jain":
      return d.veg_type === "veg" && d.jain_friendly;
    case "eggetarian":
      return d.veg_type !== "nonveg";
    case "nonveg":
      return true;
  }
}
export function effectiveBudget(defaultBudget: number, temporary?: number) {
  return Math.min(defaultBudget, temporary ?? defaultBudget);
}
export async function ownCart(user: Identity) {
  const userId = user._id;
  return Cart.findOneAndUpdate(
    { userId },
    {
      $setOnInsert: {
        userId,
        items: [],
        version: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
    { upsert: true, timestamps: false, returnDocument: "after" },
  ).orFail();
}

// Only use a verified principal. Missing catalog entries fail closed.
export async function reviewCart(
  user: Identity,
  cart: InstanceType<typeof Cart> | null,
) {
  if (!cart?.items.length) return [];
  if (!cart.userId.equals(user._id)) throw new Error("Cart owner mismatch");
  const rows = await Dish.find({
    id: { $in: cart.items.map((i) => i.dish_id) },
  });
  const allowed = new Set(
    rows.filter((d) => compatible(user, d)).map((d) => d.id),
  );
  const removed = cart.items
    .filter((i) => !allowed.has(i.dish_id))
    .map((i) => i.dish_id);
  if (removed.length) {
    for (let i = cart.items.length - 1; i >= 0; i--)
      if (!allowed.has(cart.items[i]!.dish_id)) cart.items.splice(i, 1);
    if (!cart.items.length) cart.restaurant_id = undefined;
    await cart.save();
  }
  return removed;
}

export async function confirmationFor(user: Identity, confirmationId: string) {
  const cart = await Cart.findOne({ userId: user._id });
  if (!cart) return null;
  return Confirmation.findOne({
    userId: user._id,
    $or: [
      {
        confirmationId: createHash("sha256")
          .update(confirmationId)
          .digest("hex"),
      },
      { confirmationId, binding: { $exists: false } },
    ],
    cartId: cart._id,
    cartVersion: cart.version,
    profileRevision: user.revision,
    usedAt: null,
    invalidatedAt: null,
    expiresAt: { $gt: new Date() },
  });
}
export function orderFor(user: Identity, id: string) {
  return Order.findOne({ userId: user._id, _id: id });
}
