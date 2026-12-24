import { test } from "node:test";
import assert from "node:assert/strict";
import { base } from "./fixture.js";
import { mock, account, prepare, search, menu, add } from "./genie-fixture.js";
import { Cart, Confirmation, Conversation, Message } from "../src/models.js";
import { http } from "./genie-fixture.js";
test("expired or edited previews must be shown again before any checkout", async () => {
  const a = await account();
  await prepare(a);
  await Confirmation.updateMany(
    { userId: a.user._id },
    { expiresAt: new Date(0) },
  );
  assert.equal((await a.send("yes")).stage, "AWAITING_CONFIRMATION");
  assert.equal(await a.count(), 0);
  const r = await fetch(base + "/api/cart", {
    method: "PATCH",
    headers: { Cookie: a.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ op: "add", dish_id: "D0001" }),
  });
  assert.equal(r.status, 200);
  assert.equal((await a.send("yes")).stage, "AWAITING_CONFIRMATION");
  assert.equal(a.state.preview?.total, 686);
  assert.equal(await a.count(), 0);
  assert.equal((await a.send("", "confirm")).stage, "PLACED");
  assert.equal(await a.count(), 1);
});
test("high-value requires two different revisions, rejects duplicate and concurrent approvals", async () => {
  const a = await account();
  await prepare(a, 6);
  const first = a.payload("yes");
  assert.equal((await a.send("yes")).stage, "AWAITING_HIGH_VALUE_CONFIRMATION");
  assert.equal(await a.count(), 0);
  assert.equal((await http(a.cookie, "genie/turn", first)).status, 409);
  const second = { ...a.payload(""), text: undefined, action: "acknowledge" };
  const attempts = await Promise.all([
    http(a.cookie, "genie/turn", second),
    http(a.cookie, "genie/turn", second),
  ]);
  await Promise.all(attempts.map((r) => r.text()));
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await a.count(), 1);
  assert.equal((await a.get()).stage, "PLACED");
  assert.equal(await Message.countDocuments({ userId: a.user._id }), 6);
  assert(
    !(await Conversation.findById(a.state.conversationId).select("+sealed"))
      ?.sealed,
  );
});
test("exactly 2000 needs one explicit approval", async () => {
  const a = await account(2000, "Pune");
  mock(
    { name: "search_restaurants", args: { restaurant_name: "Chaat Point 23" } },
    { name: "get_menu", args: { restaurant_id: "R023" } },
    add("D0558", 20),
  );
  const r = await a.send("Add 20 peanut chikki");
  assert.equal(r.stage, "AWAITING_CONFIRMATION", r.code);
  assert.equal(a.state.preview?.total, 2000);
  assert.equal((await a.send("yes")).stage, "PLACED");
});

test("model recommendation is grounded and the first yes only creates a preview", async () => {
  const a = await account();
  mock(search, menu, { name: "respond", args: { dish_id: "D0001" } });
  const response = await a.send("Suggest only a dosa");
  assert.match(response.text, /Mysore Masala Dosa.*343/);
  assert.equal(response.stage, "DRAFT");
  assert.equal((await a.send("yes")).stage, "AWAITING_CONFIRMATION");
  assert.equal(await a.count(), 0);
  const stored = await Conversation.findById(a.state.conversationId)
    .select("+sealed")
    .orFail();
  assert(stored.sealed);
  assert(!JSON.stringify(await a.get()).includes(stored.sealed));
  mock({ name: "place_order", args: { confirmed: true, big_order_ack: true } });
  assert.equal(
    (await a.send("nice, that sounds good")).code,
    "FORBIDDEN_ACTION",
  );
  await a.send("yes");
  assert.equal(await a.count(), 0);
});
test("multi-item ambiguity and profile edits revoke previous approval", async () => {
  const a = await account();
  await prepare(a);
  mock(search, menu, add("D0005"));
  await a.send("Add one idli");
  const result = await a.send("swap it");
  assert.match(result.text, /Which cart item/);
  assert.equal(
    result.events.filter((e) => e.type === "clarification_required").length,
    1,
  );
  assert.equal((await a.send("preview")).stage, "AWAITING_CONFIRMATION");
  const response = await fetch(base + "/api/profile", {
    method: "PATCH",
    headers: { Cookie: a.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ revision: 0, budget: 1000 }),
  });
  assert.equal(response.status, 200);
  assert.equal((await a.send("yes")).stage, "AWAITING_CONFIRMATION");
  assert.equal(await a.count(), 0);
});
test("two first acknowledgements cannot advance both high-value stages after a cart edit", async () => {
  const a = await account();
  await prepare(a, 6);
  await a.send("yes");
  mock({
    name: "add_to_cart",
    args: { op: "set", dish_id: "D0001", quantity: 7 },
  });
  assert.equal(
    (await a.send("Set the dosa quantity to 7")).stage,
    "AWAITING_CONFIRMATION",
  );
  assert.equal((await a.send("yes")).stage, "AWAITING_HIGH_VALUE_CONFIRMATION");
  assert.equal(await a.count(), 0);
  assert.equal(a.state.preview?.total, 2401);
});
test("aborting after message_start prevents submission and credential reuse", async () => {
  const a = await account();
  await prepare(a);
  const controller = new AbortController();
  const response = await fetch(base + "/api/genie/turn", {
    method: "POST",
    signal: controller.signal,
    headers: { Cookie: a.cookie, "Content-Type": "application/json" },
    body: JSON.stringify(a.payload("yes")),
  });
  const reader = response.body!.getReader();
  await reader.read();
  controller.abort();
  for (let i = 0; i < 50; i++) {
    const row = await Conversation.findById(a.state.conversationId);
    if (!row?.busyUntil) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(await a.count(), 0);
  assert.equal((await Cart.findOne({ userId: a.user._id }))?.items.length, 1);
});

test("an uncertain placement is reconciled through tracking without submitting a second order", async () => {
  const a = await account();
  await prepare(a);
  await a.send("yes");
  await Conversation.updateOne(
    { _id: a.state.conversationId },
    { stage: "PLACING", lastOrder: null },
  );
  const response = await a.send("yes");
  assert.equal(response.stage, "PLACED");
  assert.deepEqual(
    response.events.flatMap((e) => (e.type === "tool_start" ? [e.name] : [])),
    ["view_cart", "track_order"],
  );
  assert.equal(await a.count(), 1);
});
