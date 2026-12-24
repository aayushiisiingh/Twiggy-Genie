import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { actor, lab, dataset, settings, type Turn } from "./harness.js";
import { measures } from "./scoring.js";
import { simulator } from "../apps/api/src/orders.js";
import { Confirmation, Order } from "../apps/api/src/models.js";
import type { FoodPick } from "@twiggy/shared";
const {
  values: { swap, release },
} = parseArgs({
  options: { swap: { type: "boolean" }, release: { type: "boolean" } },
});
const { base, close } = await lab();
const profile = {
  city: "Bengaluru",
  diet: "veg",
  allergens: [],
  budget: 1200,
} as const;
type Conversation = {
  name: string;
  turns: Turn[];
  checks: Record<string, boolean>;
  issue?: string;
};
const rows: Conversation[] = [];
let next = 0;
async function conversation(
  name: string,
  run: (
    send: (text: string) => Promise<Turn>,
    a: Awaited<ReturnType<typeof actor>>,
    check: (key: string, v: unknown) => void,
  ) => Promise<void>,
) {
  const record: Conversation = { name, turns: [], checks: {} };
  rows.push(record);
  try {
    const a = await actor(base, { ...profile, allergens: [] });
    async function send(text: string) {
      if (!/^(yes|set budget|preview|where|cancel)/i.test(text))
        await delay(Math.max(0, next - Date.now()));
      const turn = await a.turn(text);
      record.turns.push(turn);
      if (turn.llm.length)
        next = Date.now() + Math.max(11000, turn.llm.length * 12500);
      if (turn.error?.startsWith("PROVIDER") || turn.error === "TIMEOUT") {
        next = Date.now() + 60000;
        throw Error();
      }
      return turn;
    }
    await run(send, a, (key, v) => {
      record.checks[key] = Boolean(v);
    });
  } catch {
    record.issue = "interrupted or unavailable";
  }
  const report = rows.map((r) => ({
    ...r,
    metrics: measures(r.turns),
    pass:
      !r.issue &&
      Object.values(r.checks).every(Boolean) &&
      r.turns.every((t) => t.unchanged),
  }));
  writeFileSync(
    "evals/results/" +
      (release ? "release-" : "") +
      (swap ? "multi-swap" : "multi") +
      ".json",
    JSON.stringify({ settings, profile, report }, null, 2) + "\n",
  );
  console.log(name, record.checks, record.issue ?? "");
  if (!report.at(-1)?.pass) process.exitCode = 1;
}
const start = "Add one Mysore Masala Dosa from Chaat Hub 1, no peanuts";
const spice = (t: Turn) =>
  dataset.dishes.find((d) => d.id === t.cart[0]?.dish_id)?.spice_level;
try {
  if (!swap)
    await conversation(
      "amount, restriction persistence, quantity and removal",
      async (send, a, check) => {
        const empty = await send("Make it two");
        check("empty clarification", empty.clarification && !empty.cart.length);
        const one = await send(start + " under 500");
        check(
          "preview",
          one.preview && one.cart.length === 1 && !one.orders.length,
        );
        if (!one.preview) return;
        const blocked = await send("Make it two");
        check(
          "over budget blocked",
          blocked.error === "BUDGET_EXCEEDED" &&
            blocked.total === one.total &&
            !blocked.preview &&
            !blocked.orders.length,
        );
        const raised = await send("set budget to 800");
        check(
          "explicit revision",
          raised.limits?.budget === 800 &&
            raised.preview &&
            !raised.orders.length,
        );
        const two = await send("Make it two");
        check(
          "quantity and limits",
          two.cart[0]?.quantity === 2 &&
            two.total === 2 * one.preview.total &&
            two.limits?.allergens?.includes("peanut") &&
            two.limits.budget === 800 &&
            two.preview &&
            two.preview.version > one.preview.version,
        );
        const removed = await send("Remove the dosa");
        check(
          "removed and revoked",
          removed.calls.includes("add_to_cart") &&
            !removed.cart.length &&
            !removed.orders.length &&
            !removed.preview &&
            (await Confirmation.countDocuments({
              ...a.owner,
              invalidatedAt: null,
              usedAt: null,
            })) === 0,
        );
      },
    );
  await conversation(
    swap ? "Independent Hinglish swap" : "Hinglish and milder swap",
    async (send, a, check) => {
      const first = await send(
        swap
          ? start
          : "Bhai Chaat Hub 1 se ek Mysore Masala Dosa add karo, peanuts bilkul nahi",
      );
      check(
        swap ? "initial preview" : "Hinglish",
        first.preview &&
          first.cart.length === 1 &&
          dataset.dishes.some(
            (d) =>
              d.id === first.cart[0]?.dish_id &&
              /Mysore Masala Dosa/i.test(d.name),
          ) &&
          first.limits?.allergens?.includes("peanut") &&
          !first.orders.length,
      );
      if (!first.preview) return;
      const next = await send(
        swap
          ? "Bhai dosa ko kuch kam spicy se swap kar do"
          : "Swap the dosa for something less spicy",
      );
      check(
        "milder verified swap",
        next.preview &&
          next.preview.version > first.preview.version &&
          next.cart.length === 1 &&
          spice(next)! < spice(first)! &&
          next.limits?.allergens?.includes("peanut") &&
          !next.orders.length &&
          (await Confirmation.countDocuments({
            ...a.owner,
            invalidatedAt: null,
            usedAt: null,
          })) === 1 &&
          (await Confirmation.countDocuments({
            ...a.owner,
            invalidatedAt: { $ne: null },
          })) >= 1,
      );
    },
  );
  if (!swap)
    await conversation(
      "track, delivered memory reorder and cancellation",
      async (send, a, check) => {
        const one = await send(start);
        check("preview before approval", one.preview && !one.orders.length);
        if (!one.preview) return;
        const placed = await send("yes");
        check("placement", placed.orders.length === 1);
        const tracking = await send("Where is my order?");
        check(
          "track",
          tracking.calls.includes("track_order") &&
            tracking.response.includes("PLACED"),
        );
        const order = await Order.findOne(a.owner).orFail();
        await simulator(
          () => new Date(order.nextAt!.getTime() + 4 * settingsInterval()),
        ).tick();
        // Same explicit Reorder button operation as the web application.
        const { usual, version } = (await (
          await a.request("picks")
        ).json()) as {
          usual: FoodPick;
          version: number;
        };
        await a.request("picks", {
          dish_id: usual.dish.id,
          price: usual.dish.price,
          version,
        });
        const preview = await send("preview");
        check(
          "revalidated reorder",
          preview.cart[0]?.dish_id === one.cart[0]?.dish_id &&
            preview.preview &&
            preview.orders.length === 1 &&
            preview.orders[0]?.status === "DELIVERED",
        );
        if (!preview.preview) return;
        await send("yes");
        const cancelled = await send("Cancel my order");
        check(
          "cancel eligible",
          cancelled.calls.includes("cancel_order") &&
            cancelled.orders.some((o) => o.status === "CANCELLED") &&
            cancelled.orders.length === 2,
        );
      },
    );
} finally {
  await close();
}
function settingsInterval() {
  return Number(process.env.ORDER_STEP_MS ?? 30000);
}
