import { createHash } from "node:crypto";
import {
  type Constraints,
  type Preferences,
  normalizeAllergen,
  allergens,
} from "@twiggy/shared";
import { compatible, effectiveBudget, type Identity } from "./ownership.js";
import type { Dish } from "./models.js";
export class CommerceError extends Error {
  constructor(
    code: string,
    public status = 409,
    readonly proposal?: { total: number; budget: number },
  ) {
    super(code);
  }
}
export function reject(code: string, status = 409): never {
  throw new CommerceError(code, status);
}
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
type Point = { lat: number; lng: number };
export function travelMinutes(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return Math.ceil((2 * 6371 * Math.asin(Math.sqrt(Math.min(1, h))) * 60) / 25);
}
export function destination(user: Identity) {
  return user.address ?? reject("ADDRESS_REQUIRED");
}
const strictest = ["jain", "veg", "eggetarian", "nonveg"] as const;
export function merge(a: Constraints = {}, b: Constraints = {}): Constraints {
  const result: Constraints = {
    allergens: [
      ...new Set([...(a.allergens ?? []), ...(b.allergens ?? [])]),
    ].sort(),
  };
  const diet = strictest.find((d) => d === a.diet || d === b.diet);
  if (diet) result.diet = diet;
  for (const key of ["budget", "max_eta_minutes"] as const) {
    const left = a[key],
      right = b[key];
    const cap =
      left == null
        ? right
        : right == null
          ? left
          : effectiveBudget(left, right);
    if (cap != null) result[key] = cap;
  }
  return result;
}
export function policy(user: Identity, extra: Constraints) {
  return merge(
    {
      diet: user.diet,
      allergens: user.allergens,
      budget: user.budget ?? undefined,
    },
    extra,
  );
}
export function permits(
  p: Constraints,
  d: Pick<
    InstanceType<typeof Dish>,
    "veg_type" | "jain_friendly" | "allergens"
  >,
) {
  const canonical = (values: string[]) =>
    values.map((v) => normalizeAllergen(v) as Preferences["allergens"][number]);
  const excluded = canonical(p.allergens ?? []);
  const listed = canonical(d.allergens);
  return (
    !!p.diet &&
    [...excluded, ...listed].every((v) => allergens.includes(v)) &&
    compatible(
      { diet: p.diet, allergens: excluded },
      {
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        allergens: listed,
      },
    )
  );
}
