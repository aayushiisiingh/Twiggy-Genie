import { EventEmitter } from "node:events";
import { orderId, pagination, type statuses } from "@twiggy/shared";
import { Order } from "./models.js";
import { orderFor, type Identity } from "./ownership.js";
import { reject } from "./safety.js";
import { config } from "./config.js";
type Status = (typeof statuses)[number];
export type Clock = () => Date;
const next: Partial<Record<Status, Status>> = {
  PLACED: "ACCEPTED",
  ACCEPTED: "PREPARING",
  PREPARING: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "DELIVERED",
};
export const orderEvents = new EventEmitter();
export function notify(order: InstanceType<typeof Order>) {
  orderEvents.emit("order:" + String(order._id));
  orderEvents.emit("status", {
    order_id: String(order._id),
    userId: String(order.userId),
    status: order.status,
    at: order.history.at(-1)?.at,
  });
}
export function initial(now: Date, delay = config.ORDER_STEP_MS) {
  return {
    status: "PLACED" as const,
    history: [{ status: "PLACED" as const, at: now }],
    nextAt: new Date(now.getTime() + delay),
  };
}
export function publicOrder(o: InstanceType<typeof Order>) {
  return {
    order_id: String(o._id),
    restaurant_id: o.restaurant_id,
    items: o.items,
    total: o.total,
    status: o.status,
    history: o.history,
    createdAt: o.createdAt,
    snapshot: o.snapshot,
  };
}
export async function track(user: Identity, id: string) {
  const o = await orderFor(user, orderId.parse(id));
  return o ? publicOrder(o) : reject("NOT_FOUND", 404);
}
export async function history(user: Identity, input: unknown) {
  const { page, limit } = pagination.parse(input);
  const orders = await Order.find({ userId: user._id })
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * limit)
    .limit(limit);
  return { orders: orders.map(publicOrder), page, limit };
}
export async function cancel(
  user: Identity,
  id: string,
  now = new Date(),
  signal?: AbortSignal,
) {
  const order = await Order.findOneAndUpdate(
    {
      _id: orderId.parse(id),
      userId: user._id,
      status: { $in: ["PLACED", "ACCEPTED"] },
    },
    {
      $set: { status: "CANCELLED" },
      $unset: { nextAt: 1 },
      $push: { history: { status: "CANCELLED", at: now } },
    },
    { returnDocument: "after", signal },
  );
  if (!order) {
    await track(user, id);
    return reject("CANNOT_CANCEL");
  }
  notify(order);
  return publicOrder(order);
}
export function simulator(
  clock: Clock = () => new Date(),
  delay = config.ORDER_STEP_MS,
) {
  async function tick() {
    const now = clock();
    // Recover overdue steps using their scheduled times, up to four per order.
    for (let pass = 0; pass < 4; pass++) {
      const due = await Order.find({
        nextAt: { $lte: now },
        status: { $in: Object.keys(next) as Status[] },
      })
        .sort({ nextAt: 1, _id: 1 })
        .limit(100);
      if (!due.length) break;
      for (const o of due) {
        const at = o.nextAt,
          status = next[o.status];
        if (!at || !status) continue;
        const updated = await Order.findOneAndUpdate(
          { _id: o._id, status: o.status, nextAt: at },
          {
            $set: {
              status,
              ...(next[status]
                ? { nextAt: new Date(at.getTime() + delay) }
                : {}),
            },
            ...(!next[status] ? { $unset: { nextAt: 1 } } : {}),
            $push: { history: { status, at } },
          },
          { returnDocument: "after" },
        );
        if (updated) notify(updated);
      }
    }
  }
  function start() {
    let stopped = false,
      timer: NodeJS.Timeout;
    async function run() {
      try {
        await tick();
      } catch {
        console.error("Order simulator tick failed");
      }
      if (!stopped) timer = setTimeout(run, Math.min(delay, 1000));
    }
    void run();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }
  return { tick, start };
}

// Resolve only an owner-scoped reference for Genie. Status and contents still
// come from track_order over HTTP, including after an ambiguous commit.
export async function orderReference(
  user: Identity,
  confirmationDigest?: string,
) {
  const row = await Order.findOne({
    userId: user._id,
    ...(confirmationDigest ? { confirmationId: confirmationDigest } : {}),
  })
    .sort({ createdAt: -1, _id: -1 })
    .select("_id");
  return row ? String(row._id) : undefined;
}
