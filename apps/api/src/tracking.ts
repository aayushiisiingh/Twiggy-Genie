import { orderId } from "@twiggy/shared";
import { authenticated, sessionFilter } from "./auth.js";
import { User, Order } from "./models.js";
import { orderEvents } from "./orders.js";

// Events are wakeups only. The database determines the owner, sequence and status.
export const subscribe = authenticated(async (user, req, res) => {
  const id = orderId.parse(req.params.id);
  const owner = { _id: id, userId: user._id };
  if (!(await Order.exists(owner))) {
    res.status(404).json({ error: "NOT_FOUND" });
    return;
  }
  if (res.destroyed) return;
  const shutdown: AbortSignal | undefined = req.app.locals.shutdownSignal;
  if (shutdown?.aborted) {
    res.status(503).end();
    return;
  }
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  let sent = 0,
    reading = false,
    dirty = false;
  function wake() {
    dirty = true;
    if (!reading) void reconcile();
  }
  async function reconcile() {
    reading = true;
    try {
      while (dirty && !res.destroyed && !res.writableEnded) {
        dirty = false;
        const row = await Order.findOne(owner).select("status history").lean();
        const valid = await User.exists({
          _id: user._id,
          ...sessionFilter(req),
        });
        if (res.destroyed || res.writableEnded) return;
        if (!valid || !row) {
          res.end();
          return;
        }
        if (row.history.length > sent) {
          sent = row.history.length;
          res.write(
            "id: " +
              sent +
              "\ndata: " +
              JSON.stringify({
                order_id: id,
                status: row.status,
                history: row.history,
              }) +
              "\n\n",
          );
          if (row.status === "DELIVERED" || row.status === "CANCELLED")
            res.end();
        } else res.write(": keepalive\n\n");
      }
    } catch {
      res.end();
    } finally {
      reading = false;
    }
  }
  const topic = "order:" + id;
  const endStream = () => res.end();
  shutdown?.addEventListener("abort", endStream, { once: true });
  orderEvents.on(topic, wake);
  const timer = setInterval(wake, 12000);
  res.once("close", () => {
    shutdown?.removeEventListener("abort", endStream);
    clearInterval(timer);
    orderEvents.off(topic, wake);
  });
  wake();
});
