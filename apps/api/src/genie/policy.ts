import {
  allergens,
  normalizeAllergen,
  type ChatState,
  type Constraints,
  type ToolOutput,
} from "@twiggy/shared";
import { merge } from "../safety.js";
import { AgentError } from "./provider.js";
import { spicePreference } from "./spice.js";
export type Limits = ChatState["restrictions"];
export type Basket = ToolOutput<"view_cart">;
export const yes = /^(?:yes|yes please|confirm|haan|han|हाँ|हां)[.!]?$/iu;
export const hinglish =
  /[\u0900-\u097f]|\b(bhai|kuch|andar|chahiye|isko|hata|kar do|nahi|jaldi|haan)\b/i;
// Normalize only known food and outlet words. Keep the original utterance for
// consent, negation, restrictions, history and the UI. Never fuzzy-match an ID.
const catalogueWords = new Map(
  Object.entries({
    मैसूर: "Mysore",
    मसाला: "Masala",
    डोसा: "Dosa",
    दोसा: "Dosa",
    इडली: "Idli",
    सांभर: "Sambar",
    रवा: "Rava",
    उपमा: "Upma",
    वड़ा: "Vada",
    पाव: "Pav",
    पनीर: "Paneer",
    टिक्का: "Tikka",
    बटर: "Butter",
    चिकन: "Chicken",
    बिरयानी: "Biryani",
    दम: "Dum",
    दाल: "Dal",
    मखनी: "Makhani",
    थाली: "Thali",
    वेज: "Veg",
    राइस: "Rice",
    फ्राइड: "Fried",
    चावल: "Rice",
    पराठा: "Paratha",
    छोले: "Chole",
    भटूरे: "Bhature",
    आलू: "Aloo",
    जीरा: "Jeera",
    गुलाब: "Gulab",
    जामुन: "Jamun",
    चाट: "Chaat",
    हब: "Hub",
    एक्सप्रेस: "Express",
    पॉइंट: "Point",
    जंक्शन: "Junction",
    हाउस: "House",
    किचन: "Kitchen",
    कॉर्नर: "Corner",
    कैफे: "Cafe",
  }),
);
function digits(s: string) {
  return s.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966));
}
export function catalogueText(s: string) {
  return digits(s)
    .replace(/^(?:bhai|भाई)[,\s]+/iu, "")
    .replace(/[\p{L}\p{M}]+/gu, (word) => catalogueWords.get(word) ?? word);
}
export const trackIntent =
  /\b(track|where is|where's|status|kah[aā]n|kidhar)\b|कहाँ|स्थिति/i;
export const cancelIntent =
  /^(?:please )?(?:cancel (?:my |the |last )*order|order cancel kar do|ऑर्डर रद्द करो)[.!]?$/iu;
export const budgetChange =
  /^(?:set|raise|change|increase|revise) (?:my |the )?(?:temporary )?budget (?:to )?(?:₹|rs\.?\s*)?(\d{1,7})[.!]?$/i;
export const editWords =
  /swap|replace|remove|hata|make it|kar do|बदल|हटा|दो कर/i;
// A model can shorten an ingredient-qualified name and then find a different,
// eligible dish. Do not substitute for an explicitly excluded ingredient.
const ingredients: Record<string, string> = {
  prawn: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  almond: "tree_nut",
  cashew: "tree_nut",
  walnut: "tree_nut",
  pistachio: "tree_nut",
};
export function conflictingIngredient(
  text: string,
  exclusions: readonly string[],
) {
  const s = text.toLowerCase();
  if (
    !exclusions.length ||
    /\b(remove|delete|swap|replace|clear|hata)\b/.test(s)
  )
    return;
  for (const match of s.matchAll(
    /\b(prawn|shrimp|crab|lobster|shellfish|egg|peanut|groundnut|soy|milk|dairy|gluten|almond|cashew|walnut|pistachio)s?\b/g,
  )) {
    const ingredient = match[1]!;
    const allergen = ingredients[ingredient] ?? normalizeAllergen(ingredient);
    if (!allergen || !exclusions.includes(allergen)) continue;
    const before = s
      .slice(0, match.index)
      .split(/[,;.!?]/)
      .at(-1)!;
    const after = s.slice(match.index + match[0].length);
    if (
      /\b(no|not|without|avoid|exclude|allerg\w*|free of|instead of|except|bina)\b/.test(
        before,
      ) ||
      /^[- ]*(?:free|allerg\w*|(?:bilkul\s+)?nahi|mat|excluded)\b/.test(after)
    )
      continue;
    return allergen;
  }
}
export function extract(text: string, old: Limits): Limits {
  const s = digits(text.toLowerCase());
  const limits: Constraints = {};
  const excluded = new Set<NonNullable<Constraints["allergens"]>[number]>();
  // Resolve explicit negative clauses before the first provider request.
  for (const match of s.matchAll(
    /tree[ _-]?nuts?|groundnuts?|peanuts?|gluten|soy(?:a)?|eggs?|dairy|milk|shellfish|मूंगफली|दूध|अंडा/g,
  )) {
    const term = match[0],
      index = match.index;
    const before = s.slice(Math.max(0, index - 48), index);
    const after = s.slice(index + term.length, index + term.length + 32);
    if (
      !/(?:\bno\b|without|avoid|allerg|exclude|free of|बिना)[^.;]*$/.test(
        before,
      ) &&
      !/(?:^[- ]?free|nahi|नहीं|allerg|मत)/.test(after)
    )
      continue;
    const key = normalizeAllergen(
      ({ मूंगफली: "peanut", दूध: "dairy", अंडा: "egg" } as Record<string, string>)[
        term
      ] ?? term,
    );
    const found = allergens.find((v) => v === key);
    if (found) excluded.add(found);
  }
  if (/(?:no|without|avoid|allerg\w* to) nuts?\b/.test(s)) {
    excluded.add("peanut");
    excluded.add("tree_nut");
  }
  limits.allergens = [...excluded];
  if (/\bjain\b|जैन/.test(s)) limits.diet = "jain";
  else if (
    /\bveg(?:etarian)?\b|शाकाहारी/.test(
      s.replace(/non[- ]?veg(?:etarian)?/g, ""),
    )
  )
    limits.diet = "veg";
  else if (s.includes("eggetarian")) limits.diet = "eggetarian";
  // Prices are whole rupees. Convert strict language once, before any
  // model filter, and persist the resulting inclusive cap across cart edits.
  const normalized = s.replace(/\b\d{1,3}(?:,\d{2,3})*,\d{3}\b/g, (value) =>
    value.replaceAll(",", ""),
  );
  const amounts = normalized.matchAll(
    /(?:under|within|below|budget(?: of)?|up to|max(?:imum)?|less than)\s*(?:₹|rs\.?|inr)?\s*(\d+)\b(?!\s*(?:min|मिनट))|(?:₹|rs\.?|inr)\s*(\d+)|(\d+)\s*(?:rupees|rs\b|ke andar|रुपये)/gi,
  );
  for (const amount of amounts) {
    const value = Number(amount[1] ?? amount[2] ?? amount[3]);
    const cap = /^(?:under|below|less than)/i.test(amount[0])
      ? value - 1
      : value;
    limits.budget = Math.min(limits.budget ?? Infinity, cap);
  }
  const eta = s.match(/(\d+)\s*(?:min|मिनट)/);
  if (eta) limits.max_eta_minutes = Number(eta[1]);
  if (
    [limits.budget, limits.max_eta_minutes].some(
      (n) =>
        n !== undefined && (!Number.isSafeInteger(n) || n < 1 || n > 1000000),
    )
  )
    throw new AgentError("INVALID_LIMIT");
  const merged: Limits = merge(old, limits);
  const heat = spicePreference(s);
  if (heat === "none") merged.max_spice_level = 0;
  else if (heat === "mild" || heat === "less")
    merged.max_spice_level = Math.min(old.max_spice_level ?? 2, 2);
  else if (heat === "spicy")
    merged.min_spice_level = Math.max(old.min_spice_level ?? 4, 4);
  else {
    // MongoDB may return null for an absent bound in older conversations.
    // Omit it from typed tool inputs, while preserving a real level zero.
    if (old.min_spice_level != null)
      merged.min_spice_level = old.min_spice_level;
    if (old.max_spice_level != null)
      merged.max_spice_level = old.max_spice_level;
  }
  return merged;
}
export function targets(text: string, cart: Basket) {
  if (cart.items.length === 1) return cart.items;
  return cart.items.filter(
    (i) =>
      text.includes(i.dish_id) ||
      i.name
        .toLowerCase()
        .split(" ")
        .some((w) => w.length > 2 && text.toLowerCase().includes(w)),
  );
}
// These short follow-ups have no explicit line identifier.
export const cheaperEdit =
  /^(?:please )?(?:(?:(?:swap|replace) (?:it|that) (?:for|with) )?something cheaper|make it cheaper|kuch sasta|कुछ सस्ता)(?: please)?[.!]?$/iu;
export function quantityEdit(text: string) {
  return text
    .match(
      /^(?:please )?(?:actually,? )?(?:make it (?:just )?|just |only )(one|two|three|four|[1-9]\d?)(?: please)?[.!]?$/i,
    )?.[1]
    ?.toLowerCase();
}
export function ambiguity(text: string, cart: Basket) {
  if (quantityEdit(text) || cheaperEdit.test(text)) {
    if (!cart.items.length) return "empty";
    if (cart.items.length > 1) return "target";
  }
  const heat = spicePreference(text);
  if (heat === "conflict") return "heat";
  if (
    heat === "less" &&
    cart.items.length > 1 &&
    targets(text, cart).length !== 1
  )
    return "target";
  if (/^(something (nice|good)|kuch acha|कुछ अच्छा)[.!]?$/i.test(text))
    return "dish";
  // "Order kar do" asks for a new item, unlike "isko do kar do".
  if (editWords.test(text.replace(/\b(?:order|add)\s+kar do\b/gi, ""))) {
    if (!cart.items.length) return "empty";
    if (targets(text, cart).length !== 1) return "target";
  }
}
export function question(kind: string, hi: boolean) {
  switch (kind) {
    case "cheaper":
      return hi
        ? "Is dish ka sasta option nahi mila. Koi aur dish dekhein?"
        : "I couldn't verify a cheaper version of this dish. Would you like to try a different dish?";
    case "heat":
      return hi
        ? "Bina teekha, halka ya teekha chahiye?"
        : "Would you like no heat, mild or spicy food?";
    case "target":
      return hi
        ? "Kaunsa item badalna hai?"
        : "Which cart item should I change?";
    case "empty":
      return hi
        ? "Cart khaali hai. Kya add karun?"
        : "Your cart is empty. Which dish should I add?";
    case "preference":
      return hi
        ? "In limits mein match nahi mila. Kaunsi preference badlein?"
        : "Nothing matched those limits. Which preference would you like to change?";
    default:
      return hi
        ? "Kya khana pasand karenge?"
        : "What dish or cuisine are you in the mood for?";
  }
}
