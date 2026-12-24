import {
  useEffect,
  useRef,
  type ReactNode,
  type ButtonHTMLAttributes,
} from "react";
import { X, LoaderCircle, Leaf, MapPin, Clock3 } from "lucide-react";
import type { FoodPick } from "@twiggy/shared";
export function Mark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 52 48"
      width="44"
      height="42"
      fill="currentColor"
    >
      <path d="M3 32a21 21 0 0 1 42 0ZM2 35h44q-1 7-9 7H11q-8 0-9-7" />
      <circle cx="24" cy="9" r="4" />
      <path d="M44 0q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9" />
      <path
        stroke="white"
        strokeWidth="2.7"
        strokeLinecap="round"
        fill="none"
        d="M15 22v1m18-1v1m-13 2q4 5 8 0"
      />
    </svg>
  );
}
export function Brand() {
  return (
    <span className="brand">
      <Mark />
      twiggy
    </span>
  );
}
export function Button({
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={"btn " + className} {...props} />;
}
export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={"card " + className}>{children}</section>;
}
export function Notice({
  children,
  bad = false,
}: {
  children: ReactNode;
  bad?: boolean;
}) {
  return (
    <div className={bad ? "warn" : "note"} role={bad ? "alert" : "status"}>
      {children}
    </div>
  );
}
export function Loading() {
  return (
    <div className="row muted" role="status">
      <LoaderCircle className="animate-spin" /> Loading…
    </div>
  );
}
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <div className="spread mb-4">
        <h2>{title}</h2>
        <Button className="icon" aria-label="Close" onClick={close}>
          <X />
        </Button>
      </div>
      {children}
    </dialog>
  );
}
export function Food({ name }: { name: string }) {
  const n = [
    /dosa|idli|south indian|vada/i,
    /paneer|naan|dal|north indian|curry|tikka/i,
    /noodle|chinese|asian/i,
    /pizza|italian/i,
    /rice|biryani/i,
    /chaat|street|samosa/i,
    /sweet|cake|dessert|jamun/i,
    /burger|sandwich|fast food/i,
    /momo|dumpling/i,
  ].findIndex((r) => r.test(name));
  return (
    <span
      role="img"
      aria-label="Food illustration"
      className="food"
      style={
        n < 0
          ? { backgroundImage: "url(/feast.svg)", backgroundSize: "cover" }
          : {
              backgroundPosition:
                (n % 3) * 50 + "% " + Math.floor(n / 3) * 50 + "%",
            }
      }
    />
  );
}
export function Diet({
  dish,
}: {
  dish: Pick<FoodPick["dish"], "veg_type" | "jain_friendly" | "allergens">;
}) {
  return (
    <small className="meta">
      <b className={dish.veg_type === "veg" ? "safe" : ""}>
        {dish.veg_type === "veg" && <Leaf />}
        {dish.veg_type}
        {dish.jain_friendly ? " · Jain-friendly" : ""}
      </b>{" "}
      · Allergens:{" "}
      {dish.allergens.join(", ").replaceAll("_", " ") || "none listed"}
    </small>
  );
}
export function DishCard({
  pick,
  add,
  busy,
  label = "Add",
}: {
  pick: FoodPick;
  add?: () => void;
  busy?: boolean;
  label?: string;
}) {
  const { dish, restaurant } = pick;
  return (
    <Card className="dish">
      <Food name={dish.name} />
      <div className="min-w-0">
        <small>
          <MapPin />
          {restaurant.name} · {restaurant.cuisine}
        </small>
        <h3>{dish.name}</h3>
        <Diet dish={dish} />
        <div className="row">
          <strong>₹{dish.price}</strong>
          <small>
            <Clock3 /> {dish.eta_minutes} min
          </small>
        </div>
      </div>
      {add && (
        <Button className="outline" disabled={busy} onClick={add}>
          {label}
        </Button>
      )}
    </Card>
  );
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const r = await fetch("/api/" + path, {
    method,
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (r.status === 204) return undefined as T;
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
}
