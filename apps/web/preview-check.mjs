import assert from "node:assert/strict";

export async function registerReviewer(page, email, password) {
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const fill = (key, value) =>
    page.locator("input[name=" + key + "]").fill(value);
  await click("Sign up");
  await fill("name", "Asha");
  await fill("email", email);
  await fill("password", password);
  await click("Continue");
  await fill("line", "1 Main Road");
  await page.selectOption("select[name=city]", "Delhi");
  await fill("lat", "28.61");
  await fill("lng", "77.20");
  await page.selectOption("select[name=diet]", "veg");
  await fill("budget", "500");
  await page.check("input[value=peanut]");
  assert(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    ),
  );
  await click("Create account");
  await page.getByLabel("Message Genie").waitFor();
}

export async function verifyGeniePreview(page, live) {
  await page
    .getByLabel("Message Genie")
    .fill(
      live
        ? "Add one Chilli Paneer from Royal Point 3"
        : "Add one Chilli Paneer",
    );
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/genie/turn")),
    page.getByRole("button", { name: "Send" }).click(),
  ]);
  assert(response.ok());
  assert(response.headers()["content-type"].includes("ndjson"));
  const events = (await response.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const calls = events
    .filter((e) => e.type === "tool_start")
    .map((e) => e.name);
  assert.equal(events.at(-1)?.state?.stage, "AWAITING_CONFIRMATION");
  assert.deepEqual(calls, [
    "view_cart",
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "preview_order",
  ]);
  assert(
    events.some(
      (e) =>
        e.type === "order_preview" && e.preview.items[0]?.dish_id === "D0053",
    ),
  );
  if (live)
    assert(
      events.some(
        (e) => e.type === "usage" && e.usage.input > 0 && e.usage.output > 0,
      ),
    );
  globalThis.console.log(live ? "Live provider" : "Scripted provider", calls);
  await page.getByRole("button", { name: "Confirm order · ₹184" }).waitFor();
}
