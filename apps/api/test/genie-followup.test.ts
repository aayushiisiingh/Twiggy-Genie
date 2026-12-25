import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mock,
  account,
  prepare,
  search,
  menu,
  add,
  http,
} from "./genie-fixture.js";
import { Conversation } from "../src/models.js";

test("expired displayed preview resets both high-value approvals after refresh", async () => {
  const a = await account();
  await prepare(a, 6);
  assert.equal((await a.send("yes")).stage, "AWAITING_HIGH_VALUE_CONFIRMATION");
  await Conversation.updateOne(
    { userId: a.user._id },
    { $set: { "preview.expires_at": new Date(0).toISOString() } },
  );
  assert.equal((await a.get()).preview?.expires_at, new Date(0).toISOString());
  const renewed = await a.send("", "acknowledge");
  assert.match(renewed.text, /preview expired/);
  assert.equal(renewed.stage, "AWAITING_CONFIRMATION");
  assert.equal((await a.send("yes")).stage, "AWAITING_HIGH_VALUE_CONFIRMATION");
  assert.equal(await a.count(), 0);
  assert.equal((await a.send("yes")).stage, "PLACED");
  assert.equal(await a.count(), 1);
});

test("price and quantity follow-ups reverify a single line and require a new approval", async () => {
  const a = await account();
  mock();
  assert.match((await a.send("actually just one")).text, /cart is empty/);
  await prepare(a, 2);
  const previous = a.payload("yes");
  const before = a.state.cart!.items[0]!;
  const cheaper = await a.send("Something cheaper");
  assert.equal(cheaper.stage, "AWAITING_CONFIRMATION", cheaper.text);
  const line = a.state.cart!.items[0]!;
  assert.match(line.name, /dosa/i);
  assert(line.price < before.price);
  assert.equal(line.quantity, 2);
  assert.equal((await http(a.cookie, "genie/turn", previous)).status, 409);
  assert.equal(
    (await a.send("Actually, just one.")).stage,
    "AWAITING_CONFIRMATION",
  );
  assert.equal((await a.get()).preview?.total, line.price);
  const unchanged = a.state.cart;
  assert.match(
    (await a.send("make it cheaper")).text,
    /couldn't verify a cheaper/,
  );
  assert.deepEqual(a.state.cart, unchanged);
  assert.equal(a.state.preview, undefined);
  await a.send("yes");
  assert.equal(await a.count(), 0);
});

test("multilingual edits ask one question and preserve multi-item carts", async () => {
  const a = await account();
  await prepare(a);
  mock(search, menu, add("D0005"));
  await a.send("Add one idli");
  const before = a.state.cart;
  assert.equal(before?.items.length, 2);
  for (const text of [
    "actually just one",
    "something cheaper",
    "kuch sasta",
    "कुछ सस्ता",
  ]) {
    const edit = await a.send(text);
    assert.equal(
      edit.events.filter((e) => e.type === "clarification_required").length,
      1,
    );
    assert.match(edit.text, /Which cart item|Kaunsa item/);
    assert.deepEqual(a.state.cart, before);
    assert.equal(a.state.preview, undefined);
  }
  assert.equal(await a.count(), 0);
});
