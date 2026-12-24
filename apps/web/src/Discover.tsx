import { useEffect, useState } from "react";
import { ArrowLeft, Search, Star } from "lucide-react";
import type { ToolOutput, FoodPick } from "@twiggy/shared";
import { api, Button, Card, DishCard, Food, Loading, Notice } from "./ui";
export type Edit = (body: Record<string, unknown>, pick?: boolean) => void;
type Props = { edit: Edit; busy: boolean };
export function Picks({
  edit,
  busy,
  version,
  revision,
}: Props & { version: number; revision: number }) {
  const [data, set] = useState<{
    meal: string;
    usual?: FoodPick;
    preferred?: FoodPick;
    version: number;
    timed: FoodPick[];
  }>();
  useEffect(() => {
    const c = new AbortController();
    api<NonNullable<typeof data>>("picks", "GET", undefined, c.signal)
      .then(set)
      .catch(() => {
        if (!c.signal.aborted) set(undefined);
      });
    return () => c.abort();
  }, [version, revision]);
  if (!data || data.version !== version) return null;
  function card(p: FoodPick, label = "Add") {
    return (
      <DishCard
        key={p.dish.id}
        pick={p}
        busy={busy}
        label={label}
        add={() =>
          edit({ dish_id: p.dish.id, price: p.dish.price, version }, true)
        }
      />
    );
  }
  return (
    <div className="stack">
      {data.usual && (
        <>
          <h3>
            Order again <small>Based on your delivered orders</small>
          </h3>
          {card(data.usual, "Reorder")}
        </>
      )}
      {data.preferred && (
        <>
          <h3>
            More {data.preferred.restaurant.cuisine}{" "}
            <small>Inferred from delivered orders</small>
          </h3>
          {card(data.preferred)}
        </>
      )}
      {data.timed.length > 0 && (
        <>
          <h3>
            {data.meal} ideas <small>India time</small>
          </h3>
          {data.timed.map((p) => card(p))}
        </>
      )}
    </div>
  );
}
export function Discover({ edit, busy, city }: Props & { city: string }) {
  const [id, open] = useState(""),
    [query, search] = useState(""),
    [data, set] = useState<
      ToolOutput<"get_menu"> | ToolOutput<"search_restaurants">
    >(),
    [error, fail] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    set(undefined);
    fail(false);
    api<NonNullable<typeof data>>(
      "restaurants" +
        (id ? "/" + id + "/menu" : "") +
        "?limit=50&is_open=true" +
        (!id && query ? "&query=" + encodeURIComponent(query) : ""),
      "GET",
      undefined,
      c.signal,
    )
      .then(set)
      .catch(() => {
        if (!c.signal.aborted) fail(true);
      });
    return () => c.abort();
  }, [id, query]);
  return (
    <section className="stack">
      {id ? (
        <Button className="plain" onClick={() => open("")}>
          <ArrowLeft />
          All restaurants
        </Button>
      ) : (
        <>
          <h1>Explore {city}</h1>
          <form
            className="row search"
            onSubmit={(e) => {
              e.preventDefault();
              search(String(new FormData(e.currentTarget).get("q")).trim());
            }}
          >
            <input
              aria-label="Search restaurants and dishes"
              name="q"
              maxLength={100}
              defaultValue={query}
              placeholder="Restaurant, dish or cuisine"
            />
            <Button type="submit">
              <Search />
              Search
            </Button>
          </form>
        </>
      )}
      <small>
        Open restaurants · Filtered by profile · Food illustrations
      </small>
      {error ? (
        <Notice bad>Could not load the menu.</Notice>
      ) : !data ? (
        <Loading />
      ) : !data.total ? (
        <Card>No compatible matches. Try another search.</Card>
      ) : "restaurants" in data ? (
        <div className="restaurants">
          {data.restaurants.map((r) => (
            <button
              key={r.id}
              onClick={() => {
                open(r.id);
                window.scrollTo(0, 0);
              }}
            >
              <Food name={r.cuisine} />
              <div>
                <div className="spread">
                  <h3>{r.name}</h3>
                  <small>
                    <Star />
                    {r.rating}
                  </small>
                </div>
                <p>{r.cuisine}</p>
                <small>
                  {r.match.name} · ₹{r.match.price} · {r.match.eta_minutes} min
                </small>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <>
          <h2>{data.restaurant.name}</h2>
          {data.dishes.map((d) => (
            <DishCard
              key={d.id}
              pick={{ dish: d, restaurant: data.restaurant }}
              busy={busy}
              add={() => edit({ op: "add", dish_id: d.id, quantity: 1 })}
            />
          ))}
        </>
      )}
    </section>
  );
}
