import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  cities,
  diets,
  signup,
  tokenResponse,
  sessionProfile,
} from "@twiggy/shared";
import { base } from "./fixture.js";
import { User, Cart, Order, Confirmation, Dish } from "../src/models.js";
import { compatible, effectiveBudget } from "../src/ownership.js";
import { loadDataset } from "../src/dataset.js";

const password = randomBytes(24).toString("hex");
const preferences = {
  city: "Bengaluru",
  budget: 500,
  diet: "nonveg",
  allergens: [],
};
const account = {
  ...preferences,
  email: "Test@Example.com",
  name: "Asha",
  password,
  address: { line: "1 Main Road", lat: 12.96, lng: 77.59 },
};
function request(
  path: string,
  cookie = "",
  body?: unknown,
  method = body ? "POST" : "GET",
  headers: Record<string, string> = {},
) {
  return fetch(base + "/api/" + path, {
    method,
    headers: { Cookie: cookie, "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
const session = (r: Response) => r.headers.get("set-cookie")!.split(";")[0]!;
async function register(name: string) {
  const email = name + "@example.com";
  const res = await request("auth/signup", "", { ...account, email });
  assert.equal(res.status, 201);
  return { cookie: session(res), user: await User.findOne({ email }).orFail() };
}
const patch = (cookie: string, data: unknown) =>
  request("profile", cookie, data, "PATCH");
const bearer = (token: string) =>
  fetch(base + "/mcp", { headers: { Authorization: "Bearer " + token } });
const tamper = (s: string) => s.slice(0, -1) + (s.endsWith("x") ? "y" : "x");
test("normalized unique signup, Argon2id, safe output and login rotation", async () => {
  const res = await request("auth/signup", "", {
    ...account,
    email: " Test@Example.com ",
  });
  assert.equal(res.status, 201);
  assert.match(res.headers.get("set-cookie")!, /HttpOnly; SameSite=Strict/);
  const cookie = session(res);
  const data = await res.json();
  assert.deepEqual(Object.keys(data), ["user"]);
  assert.equal(sessionProfile.parse(data.user).email, "test@example.com");
  const saved = await User.findOne({ email: "test@example.com" })
    .select("+passwordHash +sessionHash")
    .orFail();
  assert(saved.passwordHash?.startsWith("$argon2id$"));
  assert(saved.sessionHash && !cookie.includes(saved.sessionHash));
  assert.equal(
    (
      await request("auth/signup", "", {
        ...account,
        email: "test@example.com",
      })
    ).status,
    409,
  );
  const login = (pw: string) =>
    request("auth/login", "", { email: account.email, password: pw });
  assert.equal((await login(password + "x")).status, 401);
  const signed = await login(password);
  assert.equal(signed.status, 200);
  assert.equal((await request("auth/session", cookie)).status, 401);
  const next = session(signed);
  assert.equal((await request("auth/session", next)).status, 200);
  assert.equal((await request("auth/session", tamper(next))).status, 401);
  const issue = () => request("auth/mcp-token", next, {});
  const first = (await (await issue()).json()).token;
  const second = (await (await issue()).json()).token;
  assert.equal((await bearer(first)).status, 401);
  assert.equal((await bearer(second)).status, 405);
  assert.equal((await request("auth/logout", next, {})).status, 204);
  assert.equal((await request("auth/session", next)).status, 401);
  assert.equal((await bearer(second)).status, 401);
});
test("invalid signup and profile fields fail closed, all four diets accepted", async () => {
  for (const diet of diets)
    assert(signup.safeParse({ ...account, diet }).success);
  for (const changes of [
    { email: "no" },
    { password: "short" },
    { name: " " },
    { allergens: ["nuts"] },
    { allergens: ["egg", "egg"] },
    { budget: 0 },
    { budget: 10.5 },
    { diet: "vegan" },
    { city: "unknown" },
    { address: { ...account.address, lat: -91 } },
    { address: { ...account.address, lng: 181 } },
    { address: { ...account.address, line: " " } },
  ]) {
    assert(!signup.safeParse({ ...account, ...changes }).success);
  }
  assert.equal(
    (await request("auth/signup", "", { ...account, password: "short" }))
      .status,
    400,
  );
  const { cookie, user } = await register("validation");
  for (const invalid of [
    { budget: -1 },
    { allergens: ["unknown"] },
    { address: { lat: 91 } },
    { userId: "x" },
    { passwordHash: "x" },
  ]) {
    assert.equal(
      (await patch(cookie, { revision: 0, ...invalid })).status,
      400,
    );
  }
  assert.equal(
    (await patch(cookie, { revision: 0, email: "new@example.com" })).status,
    403,
  );
  assert.equal(
    (
      await patch(cookie, {
        revision: 0,
        email: "New@example.com",
        currentPassword: password,
      })
    ).status,
    200,
  );
  assert.equal((await User.findById(user._id))?.email, "new@example.com");
});
test("missing or expired cookie, cross-site writes and body identity rejected", async () => {
  assert.equal((await patch("", { budget: 100, revision: 0 })).status, 401);
  for (const url of ["auth/session", "cart", "orders/1", "confirmations/1"])
    assert.equal((await request(url)).status, 401);
  const { cookie, user } = await register("private");
  assert.equal(
    (
      await request("profile", cookie, { budget: 1, revision: 0 }, "PATCH", {
        Origin: "https://other.example",
      })
    ).status,
    403,
  );
  assert.equal(
    (await patch(cookie, { userId: "other", budget: 1, revision: 0 })).status,
    400,
  );
  await User.updateOne({ _id: user._id }, { sessionExpiresAt: new Date(0) });
  assert.equal((await request("auth/session", cookie)).status, 401);
  assert.equal((await User.findById(user._id))?.budget, 500);
});
test("evaluation accounts have deterministic independent addresses, exact token shape and expiry", async () => {
  const issue = async (city: string) =>
    tokenResponse.parse(
      await (await request("eval/token", "", { ...preferences, city })).json(),
    ).token;
  for (const city of cities) {
    const a = await issue(city),
      b = await issue(city);
    assert.notEqual(a, b);
    const users = await User.find({ city, syntheticAddress: true }).lean();
    assert.equal(users.length, 2);
    assert.notDeepEqual(users[0]?._id, users[1]?._id);
    assert.deepEqual(users[0]?.address, users[1]?.address);
    assert(users.every((u) => u.address && !u.email && !u.passwordHash));
    assert.equal((await bearer(tamper(a))).status, 401);
    assert.equal((await request("auth/session", "twiggy=" + a)).status, 401);
    await User.updateMany(
      { city, syntheticAddress: true },
      { tokenExpiresAt: new Date(0) },
    );
    assert.equal((await bearer(a)).status, 401);
  }
});
const line = { dish_id: "D0001", quantity: 1, price: 343 };
async function preview(cart: InstanceType<typeof Cart>, revision: number) {
  return Confirmation.create({
    userId: cart.userId,
    cartId: cart._id,
    cartVersion: cart.version,
    profileRevision: revision,
    total: 343,
    confirmationId: randomBytes(16).toString("hex"),
    expiresAt: new Date(Date.now() + 60000),
  });
}
test("two authenticated users cannot read or mutate another cart, order, confirmation or profile", async () => {
  const a = await register("owner"),
    b = await register("other");
  const get = async (cookie: string) => (await request("cart", cookie)).json();
  const first = await get(a.cookie);
  assert.equal((await get(a.cookie))._id, first._id);
  assert.notEqual((await get(b.cookie))._id, first._id);
  assert.equal(
    (await request("cart?userId=" + a.user._id, b.cookie)).status,
    400,
  );
  const cart = await Cart.findById(first._id).orFail();
  const c = await preview(cart, 0);
  const order = await Order.create({
    userId: a.user._id,
    restaurant_id: "R001",
    cartVersion: 0,
    confirmationId: "order-owned",
    items: [line],
    total: 343,
  });
  for (const path of [
    "orders/" + order._id,
    "confirmations/" + c.confirmationId,
  ]) {
    assert.equal((await request(path, a.cookie)).status, 200);
    assert.equal((await request(path, b.cookie)).status, 404);
    assert.equal(
      (await request(path, b.cookie, { total: 0 }, "PATCH")).status,
      404,
    );
  }
  assert.equal(
    (await request("cart/" + cart._id, b.cookie, { items: [] }, "PATCH"))
      .status,
    404,
  );
  assert.equal(
    (await patch(b.cookie, { revision: 0, userId: a.user._id, budget: 20 }))
      .status,
    400,
  );
  assert.equal(
    (await patch(b.cookie, { revision: 0, budget: 20 })).status,
    200,
  );
  assert.equal((await User.findById(a.user._id))?.budget, 500);
  assert.equal(
    (await request("confirmations/" + c.confirmationId, a.cookie)).status,
    200,
  );
});
test("each safety edit invalidates checkout, stale edits fail and carts are revalidated", async () => {
  const { user, cookie } = await register("safety");
  const [veg, meat] = loadDataset().dishes;
  await Dish.insertMany([{ ...veg, allergens: ["peanut"] }, meat]);
  const cart = await Cart.create({
    userId: user._id,
    restaurant_id: "R001",
    items: [line, { ...line, dish_id: "D0002" }],
  });
  assert.equal((await patch(cookie, { revision: 0, diet: "veg" })).status, 409);
  const edits = [
    { diet: "veg", confirmRestrictionsChange: true },
    { allergens: ["peanut"] },
    { budget: 300 },
    { address: { ...account.address, line: "2 Main Road" } },
    { city: "Delhi" },
  ];
  for (const [revision, edit] of edits.entries()) {
    const c = await preview(await Cart.findById(cart._id).orFail(), revision);
    const path = "confirmations/" + c.confirmationId;
    assert.equal((await request(path, cookie)).status, 200);
    const result = await patch(cookie, { revision, ...edit });
    assert.equal(result.status, 200);
    const data = await result.json();
    assert.deepEqual(
      data.removed,
      revision === 0 ? ["D0002"] : revision === 1 ? ["D0001"] : [],
    );
    assert.equal((await request(path, cookie)).status, 404);
    assert((await Confirmation.findById(c._id))?.invalidatedAt);
  }
  assert.equal(
    (await patch(cookie, { revision: 5, allergens: [] })).status,
    409,
  );
  assert.equal((await patch(cookie, { revision: 0, budget: 999 })).status, 409);
  assert.equal((await Cart.findById(cart._id))?.items.length, 0);
});
test("diet matrix, allergens and temporary budget cannot increase the stored cap", () => {
  const dish = {
    veg_type: "egg" as const,
    allergens: [],
    jain_friendly: false,
  };
  for (const diet of diets)
    assert.equal(
      compatible({ diet, allergens: [] }, dish),
      ["nonveg", "eggetarian"].includes(diet),
    );
  assert(!compatible({ diet: "eggetarian", allergens: ["egg"] }, dish));
  assert(
    !compatible({ diet: "jain", allergens: [] }, { ...dish, veg_type: "veg" }),
  );
  assert(
    compatible(
      { diet: "jain", allergens: [] },
      { ...dish, veg_type: "veg", jain_friendly: true },
    ),
  );
  assert.equal(effectiveBudget(500, 800), 500);
  assert.equal(effectiveBudget(500, 300), 300);
});
test("login throttles repeated attempts", async () => {
  let status = 0;
  for (let i = 0; i < 16; i++)
    status = (await request("auth/login", "", {})).status;
  assert.equal(status, 429);
});
