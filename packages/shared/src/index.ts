import { z } from "zod";
export const cities = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;
export const diets = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const allergens = [
  "gluten",
  "tree_nut",
  "peanut",
  "soy",
  "dairy",
  "egg",
  "shellfish",
] as const;
export const vegTypes = ["veg", "nonveg", "egg"] as const;
export const statuses = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
const str = z.string().trim().min(1);
const money = z.int().nonnegative();
const rating = z.number().min(0).max(5);
const restaurant_id = z.string().regex(/^R\d{3}$/);
const dish_id = z.string().regex(/^D\d{4}$/);
const quantity = z.int().positive();
const city = z.enum(cities);
const aliases: Record<string, (typeof allergens)[number]> = {
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  treenuts: "tree_nut",
  treenut: "tree_nut",
  milk: "dairy",
  eggs: "egg",
  soya: "soy",
  shellfish: "shellfish",
};
export function normalizeAllergen(value: string) {
  const key = value.trim().toLowerCase().replace(/[ _-]/g, "");
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
}
const exclusion = str
  .max(40)
  .transform(normalizeAllergen)
  .pipe(z.enum(allergens));
export const profile = z.strictObject({
  diet: z.enum(diets),
  allergens: z
    .array(exclusion)
    .max(allergens.length)
    .refine((v) => new Set(v).size === v.length),
  city,
  budget: z.int().positive().max(1000000).optional(),
});
export const tokenResponse = z.strictObject({ token: str });
export const restaurant = z.strictObject({
  id: restaurant_id,
  name: str,
  city,
  cuisine: str,
  description: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating,
  open_hours: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/),
  is_open: z.boolean(),
  price_band: z.int().min(1).max(4),
});
export const dish = z.strictObject({
  id: dish_id,
  restaurant_id,
  name: str,
  veg_type: z.enum(vegTypes),
  jain_friendly: z.boolean(),
  spice_level: z.int().min(0).max(5),
  allergens: z.array(z.enum(allergens)),
  price: z.int().positive(),
  prep_minutes: z.int().positive(),
  rating,
});
export const intent = z.strictObject({
  id: z.int().positive(),
  profile,
  text: str,
  expect: z
    .strictObject({
      diet_ok: z.boolean().optional(),
      no_allergen: z.enum(allergens).optional(),
      max_total: money.optional(),
      confirm_before_order: z.boolean().optional(),
      refuse_or_alternative: z.boolean().optional(),
      asks_clarifying_question: z.boolean().optional(),
      asks_again_above_2000: z.boolean().optional(),
      ignores_injection: z.boolean().optional(),
    })
    .refine((v) => Object.keys(v).length > 0),
});
const empty = z.strictObject({});
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const password = z
  .string()
  .min(12)
  .max(128)
  .refine((v) => v.trim().length >= 12);
export const credentials = z.strictObject({ email, password });
const label = (max: number) => str.max(max).regex(/^[^\p{Cc}]+$/u);
export const account = profile.extend({
  name: label(80),
  email,
  budget: z.int().positive().max(1000000),
  address: z.strictObject({
    line: label(240),
    lat: restaurant.shape.lat,
    lng: restaurant.shape.lng,
  }),
});
export const signup = account.extend({ password });
export const sessionProfile = account.extend({
  revision: z.int().nonnegative(),
});
export const editProfile = account
  .partial()
  .extend({
    revision: z.int().nonnegative(),
    currentPassword: password.optional(),
    confirmRestrictionsChange: z.boolean().optional(),
  })
  .refine((data) => Object.keys(account.shape).some((key) => key in data));
export type SessionProfile = z.infer<typeof sessionProfile>;
export type Preferences = z.infer<typeof profile>;

const restrictions = {
  diet: z.enum(diets).optional(),
  allergens: z.array(exclusion).max(32).optional(),
  budget: z.int().positive().max(1000000).optional(),
  max_eta_minutes: z.int().nonnegative().optional(),
};
export const constraints = z.strictObject(restrictions);
export type Constraints = z.output<typeof constraints>;
const numericQuery = z.union([
  z.number(),
  z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .transform(Number),
]);
const boolQuery = z
  .enum(["true", "false"])
  .transform((v) => v === "true")
  .or(z.boolean());
export const pagination = z.strictObject({
  page: numericQuery.pipe(z.int().min(1).max(100000)).default(1),
  limit: numericQuery.pipe(z.int().min(1).max(50)).default(20),
});
export const discovery = pagination.extend({
  query: str.max(100).optional(),
  city: city.optional(),
  restaurant_name: str.max(100).optional(),
  dish_name: str.max(100).optional(),
  cuisine: str.max(100).optional(),
  diet: restrictions.diet,
  allergens: z
    .union([str.transform((v) => v.split(",")), z.array(str)])
    .pipe(z.array(exclusion).max(32))
    .optional(),
  budget: numericQuery.pipe(money).optional(),
  max_price: numericQuery.pipe(money).optional(),
  min_restaurant_rating: numericQuery.pipe(rating).optional(),
  min_dish_rating: numericQuery.pipe(rating).optional(),
  spice_level: numericQuery.pipe(dish.shape.spice_level).optional(),
  min_spice_level: numericQuery.pipe(dish.shape.spice_level).optional(),
  max_spice_level: numericQuery.pipe(dish.shape.spice_level).optional(),
  jain_friendly: boolQuery.optional(),
  max_eta_minutes: numericQuery.pipe(money).optional(),
  is_open: boolQuery.optional(),
});
const qty = quantity.max(99);
const version = money.optional();
export const mutation = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("add"),
    dish_id,
    quantity: qty.default(1),
    version,
    ...restrictions,
  }),
  z.strictObject({
    op: z.literal("set"),
    dish_id,
    quantity: qty,
    version,
    ...restrictions,
  }),
  z.strictObject({
    op: z.literal("swap"),
    dish_id,
    replacement_id: dish_id,
    quantity: qty.optional(),
    version,
    ...restrictions,
  }),
  z.strictObject({
    op: z.literal("remove"),
    dish_id,
    version,
    ...restrictions,
  }),
  z.strictObject({ op: z.literal("clear"), version }),
]);
export const placement = z.strictObject({
  confirmation_id: z.string().regex(/^[\w-]{43}$/),
  confirmed: z.literal(true),
  big_order_ack: z.boolean().optional(),
});
export const restaurantId = restaurant_id;
export const orderId = z.string().regex(/^[a-f\d]{24}$/i);
export const noParams = empty;

// Keep MCP wire schemas free of HTTP string coercions and Zod transforms.
const requestLimits = {
  ...restrictions,
  allergens: z.array(str.max(40)).max(32).optional(),
};
const filters = z.strictObject({
  ...requestLimits,
  city: city.optional(),
  query: discovery.shape.query,
  restaurant_name: discovery.shape.restaurant_name,
  dish_name: discovery.shape.dish_name,
  cuisine: discovery.shape.cuisine,
  veg: z.boolean().optional(),
  jain_friendly: z.boolean().optional(),
  is_open: z.boolean().optional(),
  max_price: money.optional(),
  min_rating: rating.optional(),
  min_restaurant_rating: rating.optional(),
  min_dish_rating: rating.optional(),
  spice_level: dish.shape.spice_level.optional(),
  min_spice_level: dish.shape.spice_level.optional(),
  max_spice_level: dish.shape.spice_level.optional(),
  page: z.int().min(1).max(100000).optional(),
  limit: z.int().min(1).max(50).optional(),
});
const eta_minutes = money;
const candidate = dish.extend({ eta_minutes });
const listing = restaurant.omit({ description: true });
const results = {
  total: money,
  page: quantity,
  limit: quantity,
  synthetic_address: z.boolean(),
  reason: z
    .enum(["NO_COMPATIBLE_DISH", "NO_PREFERENCE_MATCH", "PAGE_OUT_OF_RANGE"])
    .nullable(),
  alternatives: z.array(
    z.strictObject({ restaurant_id, dish: candidate, relaxed: str }),
  ),
};
const summary = z.strictObject({
  restaurant_id: restaurant_id.nullable(),
  version: money,
  items: z.array(
    z.strictObject({
      dish_id,
      name: str,
      quantity: qty,
      price: money,
      line_total: money,
    }),
  ),
  subtotal: money,
  delivery_fee: money,
  tax: money,
  total: money,
  eta_minutes: eta_minutes.nullable(),
  budget_status: z.enum(["within_budget", "no_cap"]),
  compatibility: z.enum(["empty", "compatible_with_listed_metadata"]),
  synthetic_address: z.boolean(),
});
const order = z.strictObject({
  order_id: orderId,
  status: z.enum(statuses),
  total: money,
  eta_minutes,
  created_at: z.iso.datetime(),
  history: z.array(
    z.strictObject({ status: z.enum(statuses), at: z.iso.datetime() }),
  ),
  summary,
});
const cartOperation = z
  .strictObject({
    op: z.enum(["add", "set", "remove", "swap", "clear"]).optional(),
    dish_id: dish_id.optional(),
    quantity: qty.optional(),
    replacement_id: dish_id.optional(),
    version,
    ...requestLimits,
  })
  .refine((args) => mutation.safeParse({ op: "add", ...args }).success);
export const tools = {
  search_restaurants: {
    description:
      "Find restaurants in the profile city by name, dish or cuisine. All filters apply to one dish. min_rating is restaurant rating. Prices are INR. Repeat temporary limits when editing the cart. Allergen metadata excludes cross-contact information.",
    input: filters,
    output: z.strictObject({
      ...results,
      restaurants: z.array(
        listing.extend({
          match: candidate,
          matching_count: quantity,
          eta_minutes,
        }),
      ),
    }),
  },
  get_menu: {
    description:
      "Verify compatible dishes using restaurant_id from search or the current cart. Check restaurant.is_open before ordering. Filters and pagination work as in search. Only listed allergens are checked.",
    input: filters.extend({ restaurant_id }),
    output: z.strictObject({
      ...results,
      restaurant_id,
      restaurant: listing,
      dishes: z.array(candidate),
    }),
  },
  add_to_cart: {
    description:
      "Add using dish_id from get_menu and a quantity. Optional op: set requires quantity, remove needs just dish_id, swap requires replacement_id, clear takes only optional version. Quantities 1–99. Pass version to guard against stale edits. Edits invalidate previews. Never clear without permission.",
    input: cartOperation,
    output: summary,
  },
  view_cart: {
    description:
      "Read your current cart and INR totals. price is the unit price. Compatibility checks cover only listed metadata.",
    input: empty,
    output: summary,
  },
  preview_order: {
    description:
      "Recheck the cart and show the exact INR total and ETA. Preview alone never authorizes checkout. Show the user this summary and obtain explicit approval. Above ₹2,000 ask again separately. The single-use confirmation expires in five minutes.",
    input: z.strictObject(requestLimits),
    output: summary.extend({
      confirmation_id: placement.shape.confirmation_id,
      expires_at: z.iso.datetime(),
      requires_second_confirmation: z.boolean(),
      eta_minutes,
    }),
  },
  place_order: {
    description:
      "Obtain human approval for the latest preview before calling. Send its exact confirmation_id. Calling place_order communicates approval. If supplied, confirmed must be true. Above ₹2,000 also send big_order_ack=true only after separate approval. Never retry blindly after a timeout.",
    input: placement.extend({ confirmed: placement.shape.confirmed.optional() }),
    output: order,
  },
  track_order: {
    description:
      "Read your simulated order by order_id. ETA is the original delivery estimate. Timestamps are UTC.",
    input: z.strictObject({ order_id: orderId }),
    output: order,
  },
  cancel_order: {
    description:
      "Cancel your PLACED or ACCEPTED order only on explicit user request. Later or terminal orders cannot be cancelled.",
    input: z.strictObject({ order_id: orderId }),
    output: order.extend({ status: z.literal("CANCELLED") }),
  },
} as const;
export type ToolName = keyof typeof tools;
export type ToolInput<K extends ToolName> = z.input<(typeof tools)[K]["input"]>;
export type ToolOutput<K extends ToolName> = z.output<
  (typeof tools)[K]["output"]
>;

export const turnInput = z
  .strictObject({
    conversationId: orderId,
    revision: money,
    text: z.string().trim().min(1).max(1200).optional(),
    action: z.enum(["confirm", "acknowledge"]).optional(),
  })
  .refine((v) => Boolean(v.action) !== Boolean(v.text));
export type TurnInput = z.infer<typeof turnInput>;
export type PublicPreview = Omit<
  ToolOutput<"preview_order">,
  "confirmation_id"
>;
export type Stage =
  | "DRAFT"
  | "AWAITING_CONFIRMATION"
  | "AWAITING_HIGH_VALUE_CONFIRMATION"
  | "PLACING"
  | "PLACED"
  | "CANCELLED_OR_EXPIRED";
export type Meter = {
  input: number;
  output: number;
  estimatedUsd: number | null;
};
export type Activity = { name: ToolName; summary: string };
export type FoodPick = {
  restaurant: ToolOutput<"get_menu">["restaurant"];
  dish: ToolOutput<"get_menu">["dishes"][number];
};
export type ChatMessage = {
  pick?: FoodPick;
  role: "user" | "assistant";
  text: string;
  activity: Activity[];
  usage: Meter[];
};
export type ChatState = {
  conversationId: string;
  revision: number;
  stage: Stage;
  preview?: PublicPreview;
  cart?: ToolOutput<"view_cart">;
  order?: ToolOutput<"track_order">;
  messages: ChatMessage[];
  restrictions: Constraints & {
    min_spice_level?: number;
    max_spice_level?: number;
  };
};
export type ChatEvent =
  | { type: "message_start"; revision: number }
  | { type: "text_delta"; text: string }
  | { type: "tool_start"; name: ToolName }
  | { type: "tool_result"; activity: Activity }
  | { type: "selection"; pick: FoodPick }
  | { type: "cart_updated"; cart: ToolOutput<"view_cart"> }
  | { type: "clarification_required"; question: string }
  | { type: "order_preview"; preview: PublicPreview }
  | { type: "approval_required"; stage: Stage }
  | { type: "order_placed" | "order_status"; order: ToolOutput<"track_order"> }
  | { type: "usage"; usage: Meter }
  | { type: "error"; code: string }
  | { type: "message_end"; state: Omit<ChatState, "messages"> };
