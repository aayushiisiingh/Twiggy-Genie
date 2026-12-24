import {
  ShoppingBag,
  Minus,
  Plus,
  Trash2,
  ShieldCheck,
  RefreshCcw,
} from "lucide-react";
import type { FoodPick, SessionProfile, PublicPreview } from "@twiggy/shared";
import type { Edit } from "./Discover";
import { Button, Food, Diet, Notice } from "./ui";
type Item = Pick<
  FoodPick["dish"],
  "name" | "price" | "veg_type" | "jain_friendly" | "allergens"
> & { dish_id: string; quantity: number };
export type Basket = {
  address?: { line: string };
  city?: string;
  items: Item[];
  restaurant_name?: string;
  version: number;
  blocked?: string;
  total: number;
  tax: number;
  delivery_fee: number;
  eta_minutes: number;
  restrictions?: { budget?: number };
};
export function Cart({
  cart,
  edit,
  busy,
  preview,
  refresh,
  review,
  profile,
}: {
  cart?: Basket;
  edit: Edit;
  busy: boolean;
  preview?: PublicPreview;
  refresh: () => void;
  review: () => void;
  profile: SessionProfile;
}) {
  return (
    <div className="basket stack">
      <div className="spread">
        <h2>
          <ShoppingBag /> Your cart
        </h2>
        <Button
          className="icon"
          disabled={busy}
          onClick={refresh}
          aria-label="Refresh cart"
        >
          <RefreshCcw />
        </Button>
      </div>
      {!cart ? (
        <p>Checking cart…</p>
      ) : cart.blocked ? (
        <>
          <Notice bad>
            Cart needs review · {cart.blocked.replaceAll("_", " ")}
          </Notice>
          <Button disabled={busy} onClick={() => edit({ op: "clear" })}>
            Clear cart
          </Button>
        </>
      ) : !cart.items.length ? (
        <div className="empty">
          <ShoppingBag />
          <h3>Your cart is empty</h3>
          <p>Ask Genie for ideas or explore restaurants nearby.</p>
        </div>
      ) : (
        <>
          <strong>{cart.restaurant_name}</strong>
          {cart.items.map((i) => (
            <div key={i.dish_id} className="cartline">
              <Food name={i.name} />
              <div>
                <div className="spread">
                  <strong>{i.name}</strong>
                  <strong>₹{i.price * i.quantity}</strong>
                </div>
                <small>₹{i.price} each</small>
                <Diet dish={i} />
                <div className="row">
                  <div className="stepper">
                    <button
                      aria-label={"Decrease " + i.name}
                      disabled={busy || i.quantity <= 1}
                      onClick={() =>
                        edit({
                          op: "set",
                          quantity: i.quantity - 1,
                          dish_id: i.dish_id,
                        })
                      }
                    >
                      <Minus />
                    </button>
                    {i.quantity}
                    <button
                      aria-label={"Increase " + i.name}
                      disabled={busy || i.quantity >= 99}
                      onClick={() =>
                        edit({
                          op: "set",
                          quantity: i.quantity + 1,
                          dish_id: i.dish_id,
                        })
                      }
                    >
                      <Plus />
                    </button>
                  </div>
                  <Button
                    className="icon"
                    aria-label={"Remove " + i.name}
                    disabled={busy}
                    onClick={() => edit({ op: "remove", dish_id: i.dish_id })}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            </div>
          ))}
          <small className="spread">
            Delivery ₹{cart.delivery_fee} · Tax ₹{cart.tax}
            <span>{cart.eta_minutes} min</span>
          </small>
          <div className="spread">
            <strong>Total payable</strong>
            <h2>₹{cart.total}</h2>
          </div>
          <small className="safe">
            <ShieldCheck /> Within ₹
            {cart.restrictions?.budget ?? profile.budget} · Matches listed
            preferences
          </small>
          <Button disabled={busy} onClick={review}>
            {preview ? "View preview" : "Review order"}
          </Button>
        </>
      )}
      <small>
        Allergen checks use listed ingredients only. Cross-contact information
        is unavailable.
      </small>
    </div>
  );
}
