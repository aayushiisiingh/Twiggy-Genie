// Count proposed filter names only. Never copy values or arbitrary model keys.
const filters = [
  "city",
  "query",
  "restaurant_name",
  "dish_name",
  "cuisine",
  "veg",
  "jain_friendly",
  "is_open",
  "max_price",
  "min_rating",
  "min_restaurant_rating",
  "min_dish_rating",
  "spice_level",
  "min_spice_level",
  "max_spice_level",
  "diet",
  "allergens",
  "budget",
  "max_eta_minutes",
];

export function searchFields(args: Record<string, unknown>) {
  return filters.filter((name) => Object.hasOwn(args, name));
}
