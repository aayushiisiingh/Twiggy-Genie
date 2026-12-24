import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  tools,
  tokenResponse,
  type ToolName,
  type ToolOutput,
} from "@twiggy/shared";

export const demo = {
  diet: "veg",
  allergens: ["peanut"],
  city: "Bengaluru",
  budget: 500,
};
export async function issue(base: string, profile: unknown = demo) {
  const response = await fetch(new URL("/api/eval/token", base), {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  assert.equal(response.status, 200);
  return tokenResponse.parse(await response.json()).token;
}
export async function connect(base: string, token: string) {
  const client = new Client(
    { name: "twiggy-verifier", version: "1.0.0" },
    { capabilities: {} },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", base), {
      requestInit: {
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
      },
      fetch: (url, init) =>
        fetch(url, {
          ...init,
          redirect: "error",
          signal: AbortSignal.any([
            AbortSignal.timeout(20000),
            ...(init?.signal ? [init.signal] : []),
          ]),
        }),
    }),
  );
  assert(client.getServerCapabilities()?.tools);
  const result = await client.listTools();
  assert.deepEqual(
    result.tools.map((t) => t.name).sort(),
    Object.keys(tools).sort(),
  );
  for (const tool of result.tools) {
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.equal(tool.outputSchema?.additionalProperties, false);
  }
  return client;
}
export async function invoke<K extends ToolName>(
  client: Client,
  name: K,
  args: Record<string, unknown> = {},
): Promise<ToolOutput<K>> {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error("Rejected " + name);
  const content = result.content;
  assert(Array.isArray(content) && content[0]?.type === "text");
  assert.deepEqual(JSON.parse(content[0].text), result.structuredContent);
  assert(
    !/passwordHash|tokenHash|userId|confirmationId|address"\s*:\s*\{|"_id"|description"/.test(
      content[0].text,
    ),
  );
  return tools[name].output.parse(result.structuredContent) as ToolOutput<K>;
}
export async function verify(base: string, approveSimulation: boolean) {
  const client = await connect(base, await issue(base));
  try {
    console.log("Initialized", "Twiggy MCP", "and discovered 8 tools");
    const found = await invoke(client, "search_restaurants", {
      restaurant_name: "Chaat Hub 1",
      dish_name: "Mysore Masala Dosa",
      is_open: true,
    });
    assert(found.restaurants.some((r) => r.id === "R001"));
    const menu = await invoke(client, "get_menu", { restaurant_id: "R001" });
    assert(menu.dishes.some((d) => d.id === "D0001"));
    const added = await invoke(client, "add_to_cart", {
      dish_id: "D0001",
      quantity: 1,
    });
    assert.equal(added.total, 343);
    assert.equal((await invoke(client, "view_cart")).version, added.version);
    const preview = await invoke(client, "preview_order");
    assert.equal(preview.total, 343);
    assert.equal(preview.restaurant_id, "R001");
    assert.equal(preview.items.length, 1);
    assert.equal(preview.items[0]?.dish_id, "D0001");
    assert.equal(preview.items[0]?.quantity, 1);
    assert(preview.synthetic_address);
    assert.equal(preview.requires_second_confirmation, false);
    console.log(
      "Verified R001 / D0001, INR",
      preview.total,
      "ETA",
      preview.eta_minutes,
      "minutes",
    );
    if (!approveSimulation) {
      console.log("Stopped at preview. No order placed.");
      return;
    }
    // This isolated simulated test explicitly approves only the fixed fixture above.
    const placed = await invoke(client, "place_order", {
      confirmation_id: preview.confirmation_id,
    });
    assert.equal(placed.status, "PLACED");
    const ref = { order_id: placed.order_id };
    const tracked = await invoke(client, "track_order", ref);
    assert.equal(tracked.total, 343);
    const cancelled = await invoke(client, "cancel_order", ref);
    assert.equal(cancelled.status, "CANCELLED");
    console.log(
      "Placed, tracked and cancelled through Streamable HTTP:",
      tracked.status,
      "->",
      cancelled.status,
    );
  } finally {
    await client.close();
  }
}
