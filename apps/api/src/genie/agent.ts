import {
  constraints,
  tools,
  type ChatState,
  type ToolOutput,
  type ToolInput,
} from "@twiggy/shared";
import { merge } from "../safety.js";
import type { Identity } from "../ownership.js";
import type { Remote, Emit } from "./client.js";
import {
  AgentError,
  type Provider,
  type Context,
  type Plan,
} from "./provider.js";
import {
  ambiguity,
  cheaperEdit,
  quantityEdit,
  catalogueText,
  conflictingIngredient,
  targets,
  question,
  type Basket,
  type Limits,
} from "./policy.js";
import { config } from "../config.js";
import {
  requestedFood,
  sameDishFamily,
  unsupportedPreferences,
} from "./ingredients.js";
import { spicePreference } from "./spice.js";

type Dish = ToolOutput<"get_menu">["dishes"][number];
export type Turn = {
  user: Identity;
  remote: Remote;
  emit: Emit;
  signal: AbortSignal;
  state: Omit<ChatState, "messages">;
  hi: boolean;
  suggestion?: Dish;
};
export function hard(limits: Limits) {
  const { min_spice_level: _min, max_spice_level: _max, ...rest } = limits;
  return constraints.parse(rest);
}
export function clarify(turn: Turn, kind: string) {
  const text = question(kind, turn.hi);
  turn.emit({ type: "clarification_required", question: text });
  return text;
}
export function cartEvent(t: Turn, cart: Basket) {
  t.state.cart = cart;
  t.emit({ type: "cart_updated", cart });
}

export async function plan(
  t: Turn,
  text: string,
  history: string[],
  provider: Provider,
) {
  const { remote, state, user, signal } = t;
  const cart = state.cart!;
  const ambiguous = ambiguity(text, cart);
  if (ambiguous) return clarify(t, ambiguous);
  const observations: unknown[] = [];
  const request = catalogueText(text);
  const food = requestedFood(request);
  const conflict = conflictingIngredient(request, [
    ...user.allergens,
    ...(state.restrictions.allergens ?? []),
  ]);
  if (conflict) {
    const question = "Which other dish would you like?";
    t.emit({ type: "clarification_required", question });
    return (
      "I cannot add that ingredient because it conflicts with your " +
      conflict.replace("_", " ") +
      " allergen exclusion. " +
      question
    );
  }
  const context: Context = {
    text: request,
    history,
    profile: {
      city: user.city,
      diet: user.diet,
      allergens: user.allergens,
      budget: user.budget,
    },
    cart,
    limits: state.restrictions,
    observations,
  };
  let restaurant: ToolOutput<"get_menu">["restaurant"] | undefined;
  const choices = new Map<string, Dish>();
  const seen = new Set<string>();
  const found = new Set<string>();
  // Search results route a single recovery read. Only a live menu can populate choices.
  const leads = new Map<string, ToolInput<"get_menu">>();
  async function verifyMenu(query: ToolInput<"get_menu">) {
    acceptMenu(query.restaurant_id, await remote.run("get_menu", query));
  }
  function acceptMenu(id: string, menu: ToolOutput<"get_menu">) {
    choices.clear();
    leads.clear();
    if (
      !menu.restaurant.is_open ||
      menu.restaurant_id !== id ||
      menu.restaurant.id !== id
    )
      return;
    restaurant = menu.restaurant;
    for (const d of menu.dishes) {
      if (
        d.restaurant_id === id &&
        food.matches(d.name) &&
        d.spice_level >= (state.restrictions.min_spice_level ?? 0) &&
        d.spice_level <= (state.restrictions.max_spice_level ?? 5)
      )
        choices.set(d.id, d);
    }
    observations.push({
      name: "get_menu",
      restaurant_id: menu.restaurant_id,
      restaurant_name: menu.restaurant.name,
      dishes: [...choices.values()],
    });
  }
  async function verifiedDish(id: string) {
    const lead = leads.get(id);
    if (!choices.has(id) && lead) await verifyMenu(lead);
    const dish = choices.get(id);
    if (!dish) throw new AgentError("UNVERIFIED_DISH");
    return dish;
  }
  const prior = targets(text, cart)[0];
  const milderSwap = spicePreference(text) === "less";
  if (milderSwap && prior && cart.restaurant_id) {
    const menu = await remote.run("get_menu", {
      restaurant_id: cart.restaurant_id,
      ...hard(state.restrictions),
      limit: 25,
    });
    const old = menu.dishes.find((d) => d.id === prior.dish_id);
    if (!old || old.spice_level === 0) return clarify(t, "preference");
    state.restrictions.max_spice_level = Math.min(
      state.restrictions.max_spice_level ?? 5,
      old.spice_level - 1,
    );
    // The same scoped menu also verifies eligible replacements.
    acceptMenu(cart.restaurant_id, menu);
    if (!choices.size) return clarify(t, "preference");
  }
  // A validated search may specify a continuation. Reuse the same menu, ID
  // validation and edit path as a multi-step model plan.
  let continuation: Plan | undefined;
  const cheaper = cheaperEdit.test(text);
  if (cheaper && prior && cart.restaurant_id) {
    await verifyMenu({
      restaurant_id: cart.restaurant_id,
      ...hard(state.restrictions),
      limit: 25,
    });
    const old = choices.get(prior.dish_id);
    if (!old || old.price !== prior.price) return clarify(t, "cheaper");
    const replacement = [...choices.values()]
      .filter(
        (d) =>
          d.price < old.price &&
          d.veg_type === old.veg_type &&
          sameDishFamily(old.name, d.name),
      )
      .sort((a, b) => a.price - b.price || b.rating - a.rating)[0];
    if (!replacement) return clarify(t, "cheaper");
    continuation = {
      name: "add_to_cart",
      args: { op: "swap", dish_id: old.id, replacement_id: replacement.id },
    };
  }
  // A single explicit edit is already fully specified by the live cart.
  // Reuse all version, budget, target and approval checks below.
  if (cart.items.length === 1 && prior) {
    const count = quantityEdit(text);
    const remove = text
      .match(/^remove (?:the )?([a-z ]+?)[.!]?$/i)?.[1]
      ?.toLowerCase();
    if (count)
      continuation = {
        name: "add_to_cart",
        args: {
          op: "set",
          dish_id: prior.dish_id,
          quantity:
            ({ one: 1, two: 2, three: 3, four: 4 } as Record<string, number>)[
              count
            ] ?? Number(count),
        },
      };
    if (
      remove &&
      prior.name
        .toLowerCase()
        .split(/[^a-z]+/)
        .includes(remove)
    )
      continuation = {
        name: "add_to_cart",
        args: { op: "remove", dish_id: prior.dish_id },
      };
  }
  for (let step = 0; step < config.GENIE_MAX_STEPS; step++) {
    signal.throwIfAborted();
    const action: Plan =
      continuation ??
      (await provider(
        { ...context, verified_dish_ids: [...choices.keys()] },
        remote.definitions,
        signal,
        (usage) => t.emit({ type: "usage", usage }),
      ));
    signal.throwIfAborted();
    continuation = undefined;
    const { name, args } = action;
    if (!remote.definitions.some((tool) => tool.name === name))
      throw new AgentError("FORBIDDEN_ACTION");
    const signature = JSON.stringify(action);
    if (seen.has(signature)) throw new AgentError("STEP_LIMIT");
    seen.add(signature);
    if (name === "respond") {
      if (typeof args.dish_id !== "string")
        return clarify(t, String(args.question ?? "preference"));
      const dish = await verifiedDish(args.dish_id);
      if (restaurant) t.emit({ type: "selection", pick: { restaurant, dish } });
      t.suggestion = dish;
      return t.hi
        ? dish.name +
            " ₹" +
            dish.price +
            " mein, lagbhag " +
            dish.eta_minutes +
            " min. Add karun?"
        : dish.name +
            " costs ₹" +
            dish.price +
            " and takes about " +
            dish.eta_minutes +
            " minutes. Would you like it in your cart?";
    }
    if (name === "view_cart") {
      observations.push({ name, result: cart });
      continue;
    }
    if (name === "search_restaurants" || name === "get_menu") {
      // Apply the same boundaries even if the provider ignores the offered
      // schema. Do this before merging anything into conversation state.
      const ignored =
        action.selection && name === "search_restaurants"
          ? unsupportedPreferences(request)
          : new Set<string>();
      // Only the user can set an upper heat limit. A guessed exact level
      // or minimum must not contradict a mild request, even on a later menu read.
      ignored.add("max_spice_level");
      if (state.restrictions.max_spice_level !== undefined) {
        ignored.add("min_spice_level");
        ignored.add("spice_level");
      }
      if (state.restrictions.min_spice_level !== undefined)
        ignored.add("spice_level");
      const input = tools[name].input.parse(
        Object.fromEntries(
          Object.entries(args).filter(([key]) => !ignored.has(key)),
        ),
      );
      // Persist additional restrictions understood by the model, always monotonically.
      const extra = constraints.parse({
        diet: input.veg
          ? merge({ diet: input.diet }, { diet: "veg" }).diet
          : input.diet,
        allergens: input.allergens,
        budget: input.budget,
        max_eta_minutes: input.max_eta_minutes,
      });
      const limits = state.restrictions;
      Object.assign(limits, merge(limits, extra));
      if (input.min_spice_level !== undefined)
        limits.min_spice_level = Math.max(
          limits.min_spice_level ?? 0,
          input.min_spice_level,
        );
      const query = {
        ...input,
        ...hard(limits),
        is_open: true,
        max_spice_level: limits.max_spice_level,
        min_spice_level: Math.max(
          input.min_spice_level ?? 0,
          limits.min_spice_level ?? 0,
        ),
        limit: name === "get_menu" ? 25 : 5,
      };
      if (name === "search_restaurants") {
        const choice = action.selection;
        const explicit = request
          .match(
            /\b(?:for|order|add|get me)\s+(\d+|two|three|four)\b(?!\s*(?:min|rupees))/i,
          )?.[1]
          ?.toLowerCase();
        const servings = explicit
          ? (({ two: 2, three: 3, four: 4 } as Record<string, number>)[
              explicit
            ] ?? Number(explicit))
          : (choice?.quantity ?? 1);
        if (choice) {
          if (!Number.isSafeInteger(servings) || servings < 1 || servings > 99)
            throw new AgentError("INVALID_PLAN");
          const cap = Math.min(
            user.budget ?? Infinity,
            limits.budget ?? Infinity,
          );
          if (isFinite(cap))
            query.max_price = Math.min(
              query.max_price ?? Infinity,
              Math.floor(cap / servings),
            );
          // Only treat a name as a hard match when grounded in the request.
          if (query.dish_name) query.dish_name = catalogueText(query.dish_name);
          if (query.restaurant_name && t.hi)
            query.restaurant_name = catalogueText(query.restaurant_name);
          if (
            query.dish_name &&
            !request.toLowerCase().includes(query.dish_name.toLowerCase())
          )
            return clarify(t, "dish");
        }
        query.dish_name = food.narrow(query.dish_name);
        const result = await remote.run(name, query);
        const candidates = result.restaurants.filter((r) =>
          food.matches(r.match.name),
        );
        choices.clear();
        leads.clear();
        for (const r of candidates) {
          found.add(r.id);
          if (r.is_open && r.match.restaurant_id === r.id)
            leads.set(r.match.id, {
              ...query,
              restaurant_id: r.id,
              page: 1,
              limit: 25,
            });
        }
        observations.push({
          name,
          reason: result.reason,
          next_tool: "get_menu",
          restaurants: candidates.map((r) => ({
            restaurant_id: r.id,
            restaurant_name: r.name,
            cuisine: r.cuisine,
            matching_count: r.matching_count,
            unverified_match: r.match,
          })),
        });
        if (choice && result.total) {
          const hit = candidates.find(
            (r) =>
              r.is_open && r.match.spice_level <= (limits.max_spice_level ?? 5),
          );
          if (!hit) return clarify(t, "preference");
          const purchase =
            choice.mode === "preview" ||
            /\b(order|add|get me|bring me)\b|ऑर्डर\s+कर[ोें]|कार्ट में डाल/i.test(
              text,
            ) ||
            servings > 1;
          const browsing =
            /\b(suggest|show(?! (?:my |the )?(?:order )?preview)|recommend only|don't add|do not add|browse|ideas|options)\b|सुझा|दिखा|मत करो|मत डाल|ऑर्डर नहीं/i.test(
              text,
            );
          continuation =
            purchase && !browsing
              ? {
                  name: "add_to_cart",
                  args: { dish_id: hit.match.id, quantity: servings },
                }
              : { name: "respond", args: { dish_id: hit.match.id } };
          continue;
        }
        if (!result.total) {
          if (choice && servings > 1) {
            return (
              "No compatible match for " +
              servings +
              " servings within your current limits" +
              (user.budget ? " (profile budget ₹" + user.budget + ")" : "") +
              ". Would you like to try another dish?"
            );
          }
          const alternative = result.alternatives.find(
            (a) =>
              food.matches(a.dish.name) &&
              a.dish.spice_level >= (limits.min_spice_level ?? 0) &&
              a.dish.spice_level <= (limits.max_spice_level ?? 5),
          );
          if (alternative) {
            const check = await remote.run("get_menu", {
              restaurant_id: alternative.restaurant_id,
              ...hard(limits),
              min_spice_level: limits.min_spice_level,
              max_spice_level: limits.max_spice_level,
              limit: 25,
            });
            const dish = check.dishes.find((d) => d.id === alternative.dish.id);
            if (check.restaurant.is_open && dish && food.matches(dish.name)) {
              t.emit({
                type: "selection",
                pick: { restaurant: check.restaurant, dish },
              });
              t.suggestion = dish;
              const question = t.hi
                ? "Yeh option add karun?"
                : "Would you like this alternative instead?";
              t.emit({ type: "clarification_required", question });
              return (
                (t.hi
                  ? "Exact match nahi mila. "
                  : "Nothing matched exactly. ") +
                dish.name +
                " · ₹" +
                dish.price +
                " · " +
                dish.eta_minutes +
                " min. " +
                question
              );
            }
          }
          if (choice) {
            const exclusions = [
              ...new Set([...user.allergens, ...(limits.allergens ?? [])]),
            ];
            return (
              "No compatible match was found under your current limits" +
              (exclusions.length
                ? ", including exclusions for " + exclusions.join(", ")
                : "") +
              ". Would you like another dish?"
            );
          }
          return clarify(t, "preference");
        }
      } else {
        if (
          !("restaurant_id" in input) ||
          (!found.has(String(input.restaurant_id)) &&
            input.restaurant_id !== cart.restaurant_id)
        )
          throw new AgentError("SEARCH_REQUIRED");
        await verifyMenu({
          ...query,
          restaurant_id: String(input.restaurant_id),
        });
        if (!choices.size) return clarify(t, "preference");
      }
      continue;
    }
    if (name !== "add_to_cart") throw new AgentError("FORBIDDEN_ACTION");
    const edit = tools.add_to_cart.input.parse(args);
    const op = edit.op ?? "add";
    if (op === "set" && prior && !food.matches(prior.name))
      return clarify(t, "preference");
    if (
      /\b(suggest only|just show|don't add|do not add|recommend only)\b/i.test(
        text,
      )
    )
      throw new AgentError("FORBIDDEN_ACTION");
    if (
      op !== "add" &&
      op !== "clear" &&
      (!prior || edit.dish_id !== prior.dish_id)
    )
      return clarify(t, "target");
    if (
      /make it two|isko do kar do|दो कर दो/i.test(text) &&
      (op !== "set" || edit.quantity !== 2)
    )
      throw new AgentError("INVALID_PLAN");
    if (milderSwap && prior && op !== "swap")
      throw new AgentError("INVALID_PLAN");
    if (
      op === "clear" &&
      !/^(?:please )?clear (?:my |the )?cart[.!]?$/i.test(text)
    )
      throw new AgentError("FORBIDDEN_ACTION");
    if (op === "remove" && !/remove|hata|delete|हटा/i.test(text))
      throw new AgentError("FORBIDDEN_ACTION");
    if (
      op === "swap" &&
      !milderSwap &&
      !cheaper &&
      !/swap|replace|instead|hata|badal|बदल/i.test(text)
    )
      throw new AgentError("FORBIDDEN_ACTION");
    let selected: Dish | undefined;
    if (op === "add" || op === "swap") {
      const id = op === "swap" ? edit.replacement_id : edit.dish_id;
      if (!id) throw new AgentError("UNVERIFIED_DISH");
      selected = await verifiedDish(id);
      if (op === "swap" && id === edit.dish_id) return clarify(t, "preference");
    }
    if (
      op !== "add" &&
      op !== "clear" &&
      !cart.items.some((i) => i.dish_id === edit.dish_id)
    )
      return clarify(t, "target");
    const limits = state.restrictions;
    Object.assign(
      limits,
      merge(
        limits,
        constraints.parse({
          budget: edit.budget,
          diet: edit.diet,
          allergens: edit.allergens,
          max_eta_minutes: edit.max_eta_minutes,
        }),
      ),
    );
    const result = await remote.run("add_to_cart", {
      ...edit,
      ...(op === "clear" ? {} : hard(limits)),
      version: cart.version,
    });
    if (selected && restaurant)
      t.emit({ type: "selection", pick: { restaurant, dish: selected } });
    cartEvent(t, result);
    if (result.items.length)
      t.emit({
        type: "text_delta",
        text:
          (t.hi ? "Cart mein " : "In your cart · ") +
          result.items
            .map(
              (i) => i.quantity + " × " + i.name + " (₹" + i.line_total + ")",
            )
            .join(", ") +
          ". ",
      });
    if (!result.items.length) {
      state.restrictions = {};
      return t.hi ? "Cart khaali hai." : "Your cart is empty.";
    }
    return null;
  }
  throw new AgentError("STEP_LIMIT");
}
