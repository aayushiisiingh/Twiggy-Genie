import { before } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { base, databaseReady } from "./fixture.js";
import { app } from "../src/app.js";
import { seedCatalog } from "../src/catalog.js";
import { Order, User } from "../src/models.js";
import type { ChatEvent, ChatState } from "@twiggy/shared";
import { AgentError, type Provider, type Plan } from "../src/genie/provider.js";

before(async () => {
  await databaseReady;
  await seedCatalog();
});
export const search = {
  name: "search_restaurants",
  args: { restaurant_name: "Chaat Hub 1" },
};
export const menu = { name: "get_menu", args: { restaurant_id: "R001" } };
export function add(dish_id = "D0001", quantity = 1): Plan {
  return { name: "add_to_cart", args: { dish_id, quantity } };
}
export function mock(...steps: Plan[]) {
  const provider: Provider = async (ctx, tools) => {
    assert(
      !tools.some((t) => t.name === "place_order" || t.name === "cancel_order"),
    );
    assert(
      !/confirmation_id|tokenHash|passwordHash|sessionHash/.test(
        JSON.stringify(ctx),
      ),
    );
    const next = steps.shift();
    if (!next) throw new AgentError("NO_STEP");
    return next;
  };
  app.locals.genieProvider = provider;
}
export function http(cookie: string, path: string, body?: unknown) {
  return fetch(base + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
export async function account(budget = 5000, city = "Bengaluru") {
  const email = randomBytes(8).toString("hex") + "@example.com";
  const res = await http("", "auth/signup", {
    email,
    password: randomBytes(24).toString("hex"),
    name: "Test",
    diet: "veg",
    allergens: [],
    budget,
    city,
    address: { line: "Private street", lat: 13.04221, lng: 77.61355 },
  });
  assert.equal(res.status, 201);
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  const user = await User.findOne({ email }).orFail();
  const get = async () =>
    (await (await http(cookie, "genie")).json()) as ChatState;
  const state = await get();
  assert(state.conversationId);
  const payload = (text: string) => ({
    conversationId: state.conversationId,
    revision: state.revision,
    text,
  });
  async function send(text: string, action?: string) {
    const response = await http(
      cookie,
      "genie/turn",
      action ? { ...payload(text), text: undefined, action } : payload(text),
    );
    assert.equal(response.status, 200);
    const raw = await response.text();
    assert(
      !/confirmation_id|tokenHash|sessionHash|Private street|sealed|Bearer /.test(
        raw,
      ),
    );
    const events: ChatEvent[] = raw
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    const last = events.at(-1);
    assert(last?.type === "message_end", raw.slice(-450));
    Object.assign(state, { preview: undefined }, last.state);
    return {
      events,
      stage: last.state.stage,
      code: events.find((e) => e.type === "error")?.code,
      text: events.map((e) => (e.type === "text_delta" ? e.text : "")).join(""),
    };
  }
  const count = () => Order.countDocuments({ userId: user._id });
  return { send, cookie, state, user, count, get, payload };
}
type Actor = Awaited<ReturnType<typeof account>>;
export async function prepare(a: Actor, qty = 1) {
  mock(search, menu, add("D0001", qty));
  const result = await a.send("Add " + qty + " Mysore Masala Dosa");
  assert.equal(
    result.stage,
    "AWAITING_CONFIRMATION",
    result.text + " " + result.code,
  );
  assert.equal(await a.count(), 0);
  return result;
}
