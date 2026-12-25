// The catalogue has dish names, not complete ingredient lists. Only use positive
// name evidence. Diet and allergen checks are separate commerce constraints.
const aliases = new Map(
  Object.entries({
    murgh: "chicken",
    murg: "chicken",
    machli: "fish",
    machhli: "fish",
    anda: "egg",
    eggs: "egg",
    prawns: "prawn",
    shrimp: "prawn",
    shrimps: "prawn",
    crabs: "crab",
    mushrooms: "mushroom",
    peanuts: "peanut",
    groundnut: "peanut",
    biryanis: "biryani",
    biriyani: "biryani",
    rolls: "roll",
    curries: "curry",
    dosas: "dosa",
    soya: "soy",
    chickpeas: "chickpea",
    lentils: "dal",
    chili: "chilli",
    chilies: "chilli",
    चिकन: "chicken",
    पनीर: "paneer",
    बिरयानी: "biryani",
    आलू: "aloo",
    मटन: "mutton",
    मछली: "fish",
    अंडा: "egg",
    झींगा: "prawn",
  }),
);
const ingredients = new Set([
  "chicken",
  "mutton",
  "fish",
  "prawn",
  "crab",
  "lobster",
  "egg",
  "paneer",
  "tofu",
  "soy",
  "beef",
  "pork",
  "lamb",
  "goat",
  "duck",
  "turkey",
  "bacon",
  "ham",
  "salmon",
  "tuna",
  "squid",
  "chickpea",
  "dal",
  "chole",
  "sprouts",
  "mushroom",
  "aloo",
  "millet",
  "quinoa",
  "peanut",
  "cashew",
  "almond",
  "chocolate",
  "fruit",
  "lemon",
  "jeera",
  "butter",
  "garlic",
  "chilli",
  "ginger",
  "tomato",
  "broccoli",
  "rava",
  "yogurt",
  "curd",
  "capsicum",
  "walnut",
  "pistachio",
  "venison",
  "veal",
  "sausage",
  "cheese",
  "spinach",
  "corn",
  "coconut",
  "onion",
  "potato",
  "milk",
  "dairy",
  "gluten",
]);
const dishes = new Set([
  "biryani",
  "curry",
  "rice",
  "noodles",
  "roll",
  "salad",
  "bowl",
  "fry",
  "dosa",
  "thali",
  "paratha",
  "khichdi",
  "tikka",
  "pizza",
  "burger",
  "soup",
  "sandwich",
  "brownie",
]);
function words(text: string) {
  return (text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? []).map(
    (w) => aliases.get(w) ?? w,
  );
}

// A price-only swap must retain the dish family and named ingredients in
// both directions. For unfamiliar dishes, allow only another size/variant.
export function sameDishFamily(current: string, candidate: string) {
  function signature(name: string) {
    const tokens = words(name);
    if (!tokens.some((word) => dishes.has(word)))
      return words(
        name.replace(/\s*\((?:regular|special|combo|large)\)$/i, ""),
      ).join(" ");
    return tokens
      .filter((word) => dishes.has(word) || ingredients.has(word))
      .sort()
      .join(" ");
  }
  const original = signature(current);
  return original.length > 0 && original === signature(candidate);
}

// Limit optional search preferences on the initial, empty-cart plan. Keep
// profile constraints, prior restrictions and safety filters independent.
export function unsupportedPreferences(request: string) {
  const omit = new Set<string>();
  const tokens = words(request);
  const meal = /^(?:breakfast|lunch|dinner|meal|snack|food|brunch)$/;
  const filler =
    /^(?:a|an|the|some|for|me|one|two|three|four|please|get|bring|order|add|want|i|like|suggest|show|recommend)$/;
  const generalMeal =
    tokens.some((w) => meal.test(w)) &&
    tokens.every(
      (w) =>
        meal.test(w) ||
        filler.test(w) ||
        /^(?:light|veg|vegetarian|jain|nonveg|eggetarian)$/.test(w),
    );
  if (generalMeal) {
    omit.add("dish_name");
    omit.add("restaurant_name");
    omit.add("cuisine");
  } else if (
    tokens.some((w) => ingredients.has(w)) &&
    tokens.some((w) => dishes.has(w)) &&
    tokens.every((w) => filler.test(w) || ingredients.has(w) || dishes.has(w))
  ) {
    // A dish name alone does not specify the outlet's cuisine.
    omit.add("cuisine");
  }
  if (
    !/\b(?:spic\w*|heat|hot|mild\w*|chill?i\w*|teekh\w*|tikh\w*|mirch\w*)\b|तीख|मिर्च/i.test(
      request,
    )
  ) {
    omit.add("min_spice_level");
    omit.add("spice_level");
  }
  return omit;
}

export function requestedFood(request: string) {
  // The source of a swap identifies the line to remove, not the new ingredient.
  const target = request
    .replace(/^.*?\b(?:swap|replace|change)\b.*?\b(?:with|for|to)\b/i, "")
    .replace(/^.*?\bhata(?: do)?\b/i, "");
  const required = new Set<string>();
  const excluded = new Set<string>();
  const kinds = new Set<string>();
  for (const clause of target
    .replace(/\binstead of\b/gi, ",without ")
    .split(/[,;.!?]|\bbut\b/i)) {
    const tokens = words(clause);
    for (const [i, term] of tokens.entries()) {
      if (!ingredients.has(term) && !dishes.has(term)) continue;
      const before = tokens.slice(Math.max(0, i - 3), i).join(" ");
      const after = tokens.slice(i + 1, i + 3).join(" ");
      if (
        /(?:^| )(?:no|not|without|avoid|exclude|except|bina|बिना|allergic to|free of)(?: any| the)?$/.test(
          before,
        ) ||
        /^(?:free|allergy|allergic|(?:bilkul )?nahi|नहीं|मत)(?: |$)/.test(after)
      ) {
        excluded.add(term);
      } else if (ingredients.has(term)) required.add(term);
      else kinds.add(term);
    }
  }
  // Preserve the dish family too: a chicken roll is not chicken biryani.
  const terms = [...required, ...(required.size ? kinds : [])];
  const matches = (name: string) => {
    const tokens = words(name);
    return (
      terms.every((term) => tokens.includes(term)) &&
      !tokens.some((term) => excluded.has(term))
    );
  };
  function narrow(name?: string) {
    if (!terms.length) return name;
    if (name && matches(name)) return words(name).join(" ");
    // Search returns one ranked dish per restaurant. Narrow before ranking
    // so other proteins cannot hide a compatible item at the same outlet.
    const [first] = terms;
    if (required.size === 1 && kinds.size === 1) {
      const phrase = terms.join(" ");
      const tokens = words(target);
      const start = tokens.indexOf(first!);
      const end = tokens.indexOf(terms[1]!);
      if (
        end > start &&
        tokens
          .slice(start + 1, end)
          .every((w) => ["fried", "dum", "kathi"].includes(w))
      )
        return tokens.slice(start, end + 1).join(" ");
      if (tokens.join(" ").includes(terms[1] + " with " + first)) return phrase;
    }
    return first;
  }
  return { matches, narrow };
}
