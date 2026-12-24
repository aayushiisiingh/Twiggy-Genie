import { useEffect, useState } from "react";
import { statuses, type ToolOutput } from "@twiggy/shared";
import { api, Button, Card, Loading, Notice } from "./ui";
import { Check, Bike } from "lucide-react";
type Progress = Pick<
  ToolOutput<"track_order">,
  "order_id" | "status" | "history"
>;
type Order = Progress & {
  createdAt: string;
  total: number;
  snapshot: {
    restaurant_name: string;
    eta_minutes: number;
    items: { name: string; quantity: number }[];
  };
};
export function Timeline({
  order,
  eta,
  onDelivered,
}: {
  order: Progress;
  eta: number;
  onDelivered?: () => void;
}) {
  const [latest, set] = useState(order),
    [offline, warn] = useState(false);
  const current =
    latest.order_id === order.order_id &&
    latest.history.length >= order.history.length
      ? latest
      : order;
  const terminal = ["CANCELLED", "DELIVERED"].includes(current.status);
  useEffect(() => {
    if (terminal) return;
    const stream = new EventSource("/api/orders/" + order.order_id + "/events");
    stream.onerror = () => warn(true);
    stream.onmessage = (e) => {
      const next = JSON.parse(e.data) as Progress;
      warn(false);
      if (next.order_id === order.order_id && next.status === "DELIVERED")
        onDelivered?.();
      if (next.order_id === order.order_id)
        set((old) =>
          old.order_id !== next.order_id ||
          next.history.length > old.history.length
            ? next
            : old,
        );
    };
    return () => stream.close();
  }, [order.order_id, terminal]);
  const steps =
    current.status === "CANCELLED"
      ? current.history.map((h) => h.status)
      : statuses.slice(0, 5);
  return (
    <section className="tracking">
      <div className="spread">
        <strong role="status">
          <Bike /> {current.status.replaceAll("_", " ")}
        </strong>
        <small>Simulated · ETA {eta} min</small>
      </div>
      <ol>
        {steps.map((s, i) => (
          <li
            key={s}
            className={i < current.history.length ? "done" : ""}
            aria-current={current.status === s ? "step" : undefined}
          >
            <span>{i < current.history.length && <Check />}</span>
            {s.toLowerCase().replaceAll("_", " ")}
          </li>
        ))}
      </ol>
      {offline && !terminal && (
        <small>Tracking interrupted. Reconnecting…</small>
      )}
    </section>
  );
}
export function Orders() {
  const [page, go] = useState(1),
    [rows, set] = useState<Order[]>(),
    [error, fail] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    set(undefined);
    fail(false);
    api<{ orders: Order[] }>(
      "orders?limit=4&page=" + page,
      "GET",
      undefined,
      c.signal,
    )
      .then((r) => set(r.orders))
      .catch(() => {
        if (!c.signal.aborted) fail(true);
      });
    return () => c.abort();
  }, [page]);
  return (
    <section className="stack">
      <h1>Your orders</h1>
      {error ? (
        <Notice bad>Could not load orders.</Notice>
      ) : !rows ? (
        <Loading />
      ) : !rows.length ? (
        <Card>
          {page === 1
            ? "No orders yet. Your confirmed orders will appear here."
            : "No more orders."}
        </Card>
      ) : (
        rows.map((o) => (
          <Card key={o.order_id}>
            <div className="spread">
              <h2>{o.snapshot.restaurant_name}</h2>
              <strong>₹{o.total}</strong>
            </div>
            <small>{new Date(o.createdAt).toLocaleString()}</small>
            <p>
              {o.snapshot.items
                .map((i) => i.quantity + " × " + i.name)
                .join(", ")}
            </p>
            <Timeline order={o} eta={o.snapshot.eta_minutes} />
          </Card>
        ))
      )}
      <div className="spread">
        {page > 1 && (
          <Button className="outline" onClick={() => go(page - 1)}>
            Newer
          </Button>
        )}
        {rows?.length === 4 && (
          <Button className="outline" onClick={() => go(page + 1)}>
            Older
          </Button>
        )}
      </div>
    </section>
  );
}
