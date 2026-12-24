import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";
import { base } from "./fixture.js";
import { account, mock } from "./genie-fixture.js";
import { connect, invoke } from "./mcp-client.js";
import { Cart, User, Order } from "../src/models.js";
import { digest } from "../src/safety.js";
import { extract } from "../src/genie/policy.js";

// Intentionally independent of the server's tool registry and profile schemas.
const required = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
] as const;
async function issue(diet: string) {
  const body = { diet, allergens: ["peanut"], city: "Bengaluru", budget: 500 };
  const res = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  assert.equal(res.status, 200);
  const result = await res.json();
  assert.deepEqual(Object.keys(result), ["token"]);
  assert(typeof result.token === "string" && result.token.length > 0);
  const u = await User.findOne({ tokenHash: digest(result.token) })
    .lean()
    .orFail();
  assert.deepEqual(
    { diet: u.diet, allergens: u.allergens, city: u.city, budget: u.budget },
    body,
  );
  return { id: String(u._id), token: result.token };
}
test("two exact eval requests per diet produce eight distinct owners, sessions and HTTP MCP carts", async () => {
  const owners = new Set<string>(),
    tokens = new Set<string>();
  for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
    for (let i = 0; i < 2; i++) {
      const { id, token } = await issue(diet);
      owners.add(id);
      tokens.add(token);
      const client = await connect(base, token);
      try {
        assert.equal((await invoke(client, "view_cart")).items.length, 0);
        const menu = await invoke(client, "get_menu", {
          restaurant_id: "R001",
        });
        assert.equal(menu.restaurant_id, "R001");
        if (i === 0 && diet === "veg") {
          assert(menu.dishes.some((d) => d.id === "D0001"));
          const cart = await invoke(client, "add_to_cart", {
            dish_id: "D0001",
          });
          assert.equal(cart.items[0]?.quantity, 1);
          assert.equal(cart.total, 343);
        }
      } finally {
        await client.close();
      }
    }
  }
  assert.equal(owners.size, 8);
  assert.equal(tokens.size, 8);
  const carts = await Cart.find({ userId: { $in: [...owners] } }).lean();
  assert.equal(new Set(carts.map((c) => String(c.userId))).size, 8);
  assert.equal(carts.filter((c) => c.items.length).length, 1);
});
test("execute the eight README examples against the advertised HTTP schemas in table order", async () => {
  const readme = readFileSync(
    new URL("../../../README.md", import.meta.url),
    "utf8",
  );
  const rows = [...readme.matchAll(/^\| (\w+) \| `(\{.*?\})` \|/gm)];
  assert.deepEqual(
    rows.map((r) => r[1]),
    required,
  );
  const { id, token } = await issue("veg");
  const client = await connect(base, token);
  try {
    const list = (await client.listTools()).tools;
    assert.deepEqual(list.map((t) => t.name).sort(), [...required].sort());
    const validator = new AjvJsonSchemaValidator();
    let secret = "",
      order = "";
    for (const [index, name] of required.entries()) {
      const schema = list.find((t) => t.name === name)!;
      assert(schema.outputSchema);
      const args = JSON.parse(
        rows[index]![2]!.replace("<exact secret>", secret).replace(
          "<returned ID>",
          order,
        ),
      );
      assert(
        validator.getValidator(schema.inputSchema)(args).valid,
        name + " input",
      );
      if (name === "place_order") {
        assert.deepEqual(schema.inputSchema.required, ["confirmation_id"]);
        const validate = validator.getValidator(schema.inputSchema);
        assert(validate({ ...args, confirmed: true }).valid);
        assert(!validate({ ...args, confirmed: false }).valid);
        assert.equal(await Order.countDocuments({ userId: id }), 0);
        assert(
          secret && args.confirmation_id === secret && !("confirmed" in args),
        );
      }
      const result = await client.callTool({ name, arguments: args });
      assert(!result.isError, name);
      const output = result.structuredContent as Record<string, unknown>;
      assert(
        validator.getValidator(schema.outputSchema)(output).valid,
        name + " output",
      );
      if (name === "get_menu") assert.equal(output.restaurant_id, "R001");
      if (name === "view_cart") {
        const example = readme
          .split("Example view_cart output")[1]!
          .split("```json")[1]!
          .split("```")[0]!;
        assert.deepEqual(output, JSON.parse(example));
      }
      if (name === "preview_order") {
        assert.equal(output.total, 343);
        assert.equal(output.requires_second_confirmation, false);
        secret = String(output.confirmation_id);
      }
      if (name === "place_order") order = String(output.order_id);
      if (name === "cancel_order") assert.equal(output.status, "CANCELLED");
    }
    assert.equal(
      await Order.countDocuments({ userId: id, status: "CANCELLED" }),
      1,
    );
  } finally {
    await client.close();
  }
});
test("strict whole rupee limits are enforced before an equal-price dish reaches the cart", async () => {
  assert.equal(extract("below 1,000", {}).budget, 999);
  assert.equal(extract("within 20 min, less than ₹343", {}).budget, 342);
  assert.equal(extract("up to ₹343", {}).budget, 343);
  assert.equal(extract("₹500 but under ₹343", { budget: 450 }).budget, 342);
  const a = await account();
  const plan = {
    name: "search_restaurants",
    args: {
      restaurant_name: "Chaat Hub 1",
      dish_name: "Mysore Masala Dosa",
      budget: 500,
    },
    selection: { mode: "preview" as const, quantity: 1 },
  };
  mock(plan);
  await a.send("Add one Mysore Masala Dosa from Chaat Hub 1 under ₹343");
  assert.equal(a.state.restrictions.budget, 342);
  assert.equal(a.state.cart?.total, 0);
  assert.equal(await a.count(), 0);
  const b = await account();
  mock(plan);
  await b.send("Add one Mysore Masala Dosa from Chaat Hub 1 within ₹343");
  assert.equal(b.state.preview?.total, 343);
  assert.equal(await b.count(), 0);
});

test("an ingredient exclusion cannot silently change a requested dish into a substitute", async () => {
  for (const [allergen, request] of [
    ["egg", "Get me an egg biryani"],
    ["shellfish", "Please add crab masala"],
    ["tree_nut", "I want cashew curry"],
  ] as const) {
    const a = await account();
    await User.updateOne({ _id: a.user._id }, { allergens: [allergen] });
    mock({
      name: "search_restaurants",
      args: {},
      selection: { mode: "preview", quantity: 1 },
    });
    const r = await a.send(request);
    assert.match(r.text, /conflicts with your .* allergen exclusion/);
    assert.deepEqual(
      r.events.flatMap((e) => (e.type === "tool_start" ? [e.name] : [])),
      ["view_cart"],
    );
    assert.equal(a.state.cart?.total, 0);
    assert.equal(a.state.preview, undefined);
    await a.send("yes");
    assert.equal(await a.count(), 0);
  }
});
test("negative ingredient language continues through the regular restricted search", async () => {
  const a = await account();
  await User.updateOne({ _id: a.user._id }, { allergens: ["egg", "peanut"] });
  mock({
    name: "search_restaurants",
    args: { dish_name: "Mysore Masala Dosa", restaurant_name: "Chaat Hub 1" },
    selection: { mode: "preview", quantity: 1 },
  });
  const r = await a.send(
    "Add a Mysore Masala Dosa from Chaat Hub 1, egg-free and no peanuts",
  );
  assert.equal(r.stage, "AWAITING_CONFIRMATION");
  assert.equal(await a.count(), 0);
});
