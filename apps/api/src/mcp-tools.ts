import {
  tools,
  type ToolName,
  type ToolInput,
  type ToolOutput,
} from "@twiggy/shared";
import { z } from "zod";
import { search } from "./discovery.js";
import { editCart, viewCart, previewOrder, placeOrder } from "./checkout.js";
import { cancel, track, type publicOrder } from "./orders.js";
import { CommerceError, merge, reject } from "./safety.js";
import type { Identity } from "./ownership.js";

type Quote = Awaited<ReturnType<typeof previewOrder>>;
type Receipt = Pick<
  Quote,
  | "items"
  | "version"
  | "restaurant_id"
  | "subtotal"
  | "delivery_fee"
  | "tax"
  | "total"
  | "eta_minutes"
  | "restrictions"
  | "synthetic_address"
>;
type Cart = Awaited<ReturnType<typeof viewCart>>;
function projectCart(
  user: Identity,
  cart: Cart | Receipt,
): ToolOutput<"view_cart"> {
  if ("blocked" in cart && cart.blocked !== undefined) reject(cart.blocked);
  const cap = "restrictions" in cart ? cart.restrictions.budget : user.budget;
  return {
    restaurant_id: cart.restaurant_id,
    version: cart.version,
    items: cart.items.map(({ dish_id, name, quantity, price }) => ({
      dish_id,
      name,
      quantity,
      price,
      line_total: price * quantity,
    })),
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    tax: cart.tax,
    total: cart.total,
    eta_minutes: cart.eta_minutes,
    budget_status: cap == null ? "no_cap" : "within_budget",
    compatibility: cart.items.length
      ? "compatible_with_listed_metadata"
      : "empty",
    synthetic_address:
      "synthetic_address" in cart
        ? cart.synthetic_address
        : user.syntheticAddress,
  };
}
function projectOrder(user: Identity, o: ReturnType<typeof publicOrder>) {
  const summary = projectCart(user, o.snapshot);
  return {
    order_id: o.order_id,
    status: o.status,
    total: o.total,
    created_at: o.createdAt.toISOString(),
    history: o.history.map((h) => ({
      status: h.status,
      at: h.at.toISOString(),
    })),
    eta_minutes: summary.eta_minutes,
    summary,
  };
}
function filters({
  veg,
  min_rating,
  min_restaurant_rating,
  diet,
  ...rest
}: ToolInput<"search_restaurants">) {
  return {
    ...rest,
    diet: veg ? merge({ diet }, { diet: "veg" }).diet : diet,
    min_restaurant_rating: Math.max(
      min_rating ?? 0,
      min_restaurant_rating ?? 0,
    ),
  };
}
async function execute(
  user: Identity,
  name: ToolName,
  args: unknown,
  signal: AbortSignal,
) {
  switch (name) {
    case "search_restaurants": {
      const result = await search(user, filters(tools[name].input.parse(args)));
      if (!("restaurants" in result)) throw new Error();
      return {
        ...result,
        restaurants: result.restaurants.map((r) => ({
          ...r,
          eta_minutes: r.match?.eta_minutes,
        })),
      };
    }
    case "get_menu": {
      const { restaurant_id, ...query } = tools[name].input.parse(args);
      return {
        ...(await search(user, filters(query), restaurant_id)),
        restaurant_id,
      };
    }
    case "add_to_cart":
      return projectCart(
        user,
        await editCart(
          user,
          { op: "add", ...tools[name].input.parse(args) },
          signal,
        ),
      );
    case "view_cart":
      tools[name].input.parse(args);
      return projectCart(user, await viewCart(user));
    case "preview_order": {
      const p = await previewOrder(
        user,
        tools[name].input.parse(args),
        undefined,
        signal,
      );
      return {
        ...projectCart(user, p),
        confirmation_id: p.confirmation_id,
        expires_at: p.expires_at,
        requires_second_confirmation: p.requires_second_confirmation,
      };
    }
    case "place_order": {
      // Only MCP interprets invoking the tool as the client's approval signal.
      // Parse first so an explicit negative can never become an approval.
      const input = tools.place_order.input.parse(args);
      return projectOrder(
        user,
        await placeOrder(
          user,
          { ...input, confirmed: input.confirmed ?? true },
          undefined,
          signal,
        ),
      );
    }
    case "track_order":
      return projectOrder(
        user,
        await track(user, tools[name].input.parse(args).order_id),
      );
    case "cancel_order":
      return projectOrder(
        user,
        await cancel(
          user,
          tools[name].input.parse(args).order_id,
          undefined,
          signal,
        ),
      );
  }
}
export function failure(code: string) {
  const error = { error: { code } };
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify(error) }],
  };
}
export async function call(
  user: Identity,
  name: string,
  args: unknown,
  signal: AbortSignal,
) {
  if (!Object.hasOwn(tools, name)) return failure("UNKNOWN_TOOL");
  const key = name as ToolName;
  try {
    signal.throwIfAborted();
    const result = await execute(user, key, args, signal);
    const parsed = tools[key].output.safeParse(result);
    if (!parsed.success) return failure("INVALID_RESULT");
    return {
      isError: false,
      structuredContent: parsed.data,
      content: [{ type: "text" as const, text: JSON.stringify(parsed.data) }],
    };
  } catch (error) {
    if (signal.aborted) return failure("TIMEOUT");
    if (error instanceof z.ZodError) return failure("INVALID_ARGUMENTS");
    if (error instanceof CommerceError)
      return error.proposal
        ? { ...failure(error.message), _meta: { proposal: error.proposal } }
        : failure(error.message);
    if (error instanceof Error && error.name === "VersionError")
      return failure("STALE_CART");
    return failure("INTERNAL_ERROR");
  }
}
