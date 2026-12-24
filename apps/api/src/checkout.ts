import mongoose from "mongoose";
import { randomBytes } from "node:crypto";
import {
  constraints,
  mutation,
  placement,
  type Constraints,
} from "@twiggy/shared";
import { Cart, Dish, Restaurant, User, Order, Confirmation } from "./models.js";
import { ownCart, type Identity } from "./ownership.js";
import {
  CommerceError,
  merge,
  policy,
  permits,
  travelMinutes,
  destination,
  digest,
  reject,
} from "./safety.js";
import { initial, notify, publicOrder, type Clock } from "./orders.js";
type Basket = InstanceType<typeof Cart>;
type Line = { dish_id: string; quantity: number };
const wall: Clock = () => new Date();

// Serialize commerce writes with profile updates. The transaction retries on write conflicts.
async function lock(principal: Identity) {
  const user = await User.findOneAndUpdate(
    { _id: principal._id },
    { $inc: { commerceSeq: 1 } },
    { returnDocument: "after", timestamps: false },
  );
  return user ?? reject("UNAUTHENTICATED", 401);
}
async function quote(
  user: Identity,
  lines: Line[],
  limits: Constraints,
  lockCatalog = false,
) {
  if (!lines.length) reject("EMPTY_CART");
  const ids = lines.map((l) => l.dish_id);
  if (new Set(ids).size !== ids.length) reject("DUPLICATE_ITEM");
  const p = policy(user, limits);
  const dishes = await Dish.find({ id: { $in: ids } });
  const items = lines.map(({ dish_id, quantity }) => {
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99)
      reject("INVALID_QUANTITY", 400);
    const d =
      dishes.find((d) => d.id === dish_id) ?? reject("DISH_NOT_FOUND", 404);
    if (!permits(p, d)) reject("DIET_OR_ALLERGEN_CONFLICT");
    if (!Number.isSafeInteger(d.price) || d.price <= 0) reject("INVALID_PRICE");
    return {
      dish_id,
      quantity,
      price: d.price,
      name: d.name,
      restaurant_id: d.restaurant_id,
      prep_minutes: d.prep_minutes,
      allergens: [...d.allergens],
      veg_type: d.veg_type,
      jain_friendly: d.jain_friendly,
    };
  });
  const restaurant_id = items[0]!.restaurant_id;
  if (items.some((i) => i.restaurant_id !== restaurant_id))
    reject("SINGLE_RESTAURANT_ONLY");
  const r =
    (await Restaurant.findOne({ id: restaurant_id }).select("-description")) ??
    reject("NOT_FOUND", 404);
  if (r.city !== user.city) reject("OUTSIDE_CITY", 403);
  if (!r.is_open) reject("RESTAURANT_CLOSED");
  const address = destination(user);
  const eta_minutes =
    Math.max(...items.map((i) => i.prep_minutes)) + travelMinutes(r, address);
  if (eta_minutes > (p.max_eta_minutes ?? Infinity)) reject("ETA_EXCEEDED");
  const total = items.reduce((sum, i) => sum + i.quantity * i.price, 0);
  if (!Number.isSafeInteger(total) || total <= 0) reject("INVALID_TOTAL");
  if (p.budget !== undefined && total > p.budget)
    throw new CommerceError("BUDGET_EXCEEDED", 409, {
      total,
      budget: p.budget,
    });
  if (lockCatalog) {
    // Take write locks on the validated catalog rows so concurrent changes cause a retry.
    await Restaurant.updateOne(
      { id: restaurant_id },
      { $inc: { __v: 1 } },
      { timestamps: false },
    );
    await Dish.updateMany(
      { id: { $in: ids } },
      { $inc: { __v: 1 } },
      { timestamps: false },
    );
  }
  return {
    restaurant_id,
    restaurant_name: r.name,
    items,
    subtotal: total,
    delivery_fee: 0,
    tax: 0,
    total,
    eta_minutes,
    requires_second_confirmation: total > 2000,
    restrictions: p,
    city: user.city,
    address: { line: address.line, lat: address.lat, lng: address.lng },
    synthetic_address: user.syntheticAddress,
  };
}
const linesOf = (cart: Basket) =>
  cart.items.map(({ dish_id, quantity }) => ({ dish_id, quantity }));
const stored = (cart: Basket) =>
  constraints.parse(cart.toObject().restrictions ?? {});
function empty(cart: Basket) {
  return {
    _id: cart._id,
    version: cart.version,
    items: [],
    restaurant_id: null,
    subtotal: 0,
    total: 0,
    tax: 0,
    delivery_fee: 0,
    eta_minutes: null,
  };
}
export async function viewCart(user: Identity) {
  const cart = await ownCart(user);
  if (!cart.items.length) return empty(cart);
  try {
    return {
      _id: cart._id,
      version: cart.version,
      ...(await quote(user, linesOf(cart), stored(cart))),
    };
  } catch (error) {
    if (!(error instanceof CommerceError)) throw error;
    return {
      _id: cart._id,
      restaurant_id: cart.restaurant_id,
      version: cart.version,
      items: linesOf(cart),
      blocked: error.message,
      total: null,
      eta_minutes: null,
    };
  }
}
async function replace(
  user: Identity,
  cart: Basket,
  items: { dish_id: string; price: number; quantity: number }[],
  restaurant_id?: string,
  limits?: Constraints,
) {
  cart.set({
    items: items.map(({ dish_id, price, quantity }) => ({
      dish_id,
      price,
      quantity,
    })),
    restaurant_id,
    restrictions: limits,
  });
  cart.markModified("items");
  await cart.save();
  await Confirmation.updateMany(
    { userId: user._id, cartId: cart._id, usedAt: null, invalidatedAt: null },
    { $set: { invalidatedAt: new Date() } },
  );
}
export async function editCart(
  principal: Identity,
  input: unknown,
  signal?: AbortSignal,
  expectedPrice?: number,
) {
  const edit = mutation.parse(input);
  return mongoose.connection.transaction(async () => {
    signal?.throwIfAborted();
    const user = await lock(principal);
    const cart = await ownCart(user);
    if (edit.version !== undefined && edit.version !== cart.version)
      reject("STALE_CART");
    const lines = linesOf(cart);
    if (edit.op === "clear") {
      await replace(user, cart, []);
      signal?.throwIfAborted();
      return empty(cart);
    }
    const index = lines.findIndex((l) => l.dish_id === edit.dish_id);
    const current = lines[index];
    if (edit.op === "add") {
      if (current) current.quantity += edit.quantity;
      else lines.push({ dish_id: edit.dish_id, quantity: edit.quantity });
    } else {
      if (!current) return reject("ITEM_NOT_FOUND", 404);
      if (edit.op === "remove") lines.splice(index, 1);
      if (edit.op === "set") current.quantity = edit.quantity;
      if (edit.op === "swap") {
        current.dish_id = edit.replacement_id;
        current.quantity = edit.quantity ?? current.quantity;
      }
    }
    if (!lines.length) {
      await replace(user, cart, []);
      signal?.throwIfAborted();
      return empty(cart);
    }
    const previous = stored(cart);
    // A dedicated authenticated budget command can revise this cart's temporary cap.
    // Neither MCP arguments nor a provider plan can create this request-local grant.
    if (
      principal.$locals.budgetRevision !== undefined &&
      edit.budget === principal.$locals.budgetRevision &&
      edit.op === "set"
    )
      previous.budget = edit.budget;
    const limits = merge(previous, edit);
    const result = await quote(user, lines, limits, true);
    if (
      expectedPrice !== undefined &&
      result.items.find((i) => i.dish_id === edit.dish_id)?.price !==
        expectedPrice
    )
      reject("PRICE_OR_CART_CHANGED");
    if (cart.restaurant_id && cart.restaurant_id !== result.restaurant_id)
      reject("SINGLE_RESTAURANT_ONLY");
    await replace(user, cart, result.items, result.restaurant_id, limits);
    signal?.throwIfAborted();
    return { ...result, version: cart.version };
  });
}
async function snapshot(user: Identity, cart: Basket, limits: Constraints) {
  const summary = await quote(user, linesOf(cart), limits, true);
  if (
    cart.restaurant_id !== summary.restaurant_id ||
    cart.items.some((item, i) => item.price !== summary.items[i]?.price)
  )
    reject("PRICE_OR_CART_CHANGED");
  const version = cart.version;
  const binding = digest(
    JSON.stringify([
      user._id,
      user.revision,
      cart._id,
      version,
      stored(cart),
      summary,
    ]),
  );
  return { summary: { ...summary, version }, binding };
}
export async function previewOrder(
  principal: Identity,
  input: unknown = {},
  clock: Clock = wall,
  signal?: AbortSignal,
) {
  const extra = constraints.parse(input);
  return mongoose.connection.transaction(async () => {
    signal?.throwIfAborted();
    const user = await lock(principal);
    const cart = await ownCart(user);
    const limits = merge(stored(cart), extra);
    const { summary, binding } = await snapshot(user, cart, limits);
    const confirmation_id = randomBytes(32).toString("base64url");
    const expiresAt = new Date(clock().getTime() + 300000);
    await Confirmation.create({
      userId: user._id,
      cartId: cart._id,
      cartVersion: cart.version,
      profileRevision: user.revision,
      confirmationId: digest(confirmation_id),
      binding,
      restrictions: limits,
      total: summary.total,
      expiresAt,
    });
    signal?.throwIfAborted();
    return { ...summary, confirmation_id, expires_at: expiresAt.toISOString() };
  });
}
export async function placeOrder(
  principal: Identity,
  input: unknown,
  clock: Clock = wall,
  signal?: AbortSignal,
) {
  const data = placement.parse(input);
  const confirmationId = digest(data.confirmation_id);
  const order = await mongoose.connection.transaction(
    async () => {
      signal?.throwIfAborted();
      const user = await lock(principal);
      const cart = await ownCart(user);
      const filter = {
        confirmationId,
        userId: user._id,
        cartId: cart._id,
        cartVersion: cart.version,
        profileRevision: user.revision,
        usedAt: null,
        invalidatedAt: null,
      };
      const c =
        (await Confirmation.findOne({
          ...filter,
          expiresAt: { $gt: clock() },
        })) ?? reject("INVALID_CONFIRMATION");
      const { summary, binding } = await snapshot(
        user,
        cart,
        constraints.parse(c.toObject().restrictions),
      );
      if (c.binding !== binding || c.total !== summary.total)
        reject("STALE_CONFIRMATION");
      if (summary.requires_second_confirmation && !data.big_order_ack)
        reject("HIGH_VALUE_ACK_REQUIRED");
      const now = clock();
      const consumed = await Confirmation.updateOne(
        { ...filter, expiresAt: { $gt: now } },
        {
          $set: {
            usedAt: now,
            ...(summary.requires_second_confirmation
              ? { secondConfirmedAt: now }
              : {}),
          },
        },
      );
      if (consumed.modifiedCount !== 1) reject("INVALID_CONFIRMATION");
      const order = await Order.create({
        userId: user._id,
        confirmationId,
        restaurant_id: summary.restaurant_id,
        cartVersion: cart.version,
        total: summary.total,
        items: cart.items.toObject(),
        snapshot: summary,
        ...initial(now),
      });
      await replace(user, cart, []);
      signal?.throwIfAborted();
      return order;
    },
    { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
  );
  notify(order);
  return publicOrder(order);
}
