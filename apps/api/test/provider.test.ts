import test from "node:test";
import assert from "node:assert/strict";
import { config } from "../src/config.js";
import { providerAdapter, usage } from "../src/genie/provider.js";
import type { Meter } from "@twiggy/shared";
const ctx = {
  text: "test",
  history: [],
  profile: {},
  cart: {},
  limits: {},
  observations: [],
};
const definitions = [
  {
    name: "get_menu",
    inputSchema: {
      type: "object" as const,
      properties: { restaurant_id: { type: "string" } },
    },
  },
];
test("OpenAI SDK parses fragmented tool arguments and reported usage from a mock HTTP stream", async () => {
  const metered: Meter[] = [];
  const provider = providerAdapter(
    () => "test-placeholder",
    async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.tools[0].function.name, "get_menu");
      assert.equal(body.stream, true);
      const chunks = [
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    function: {
                      name: "get_menu",
                      arguments: '{"restaurant_id":"',
                    },
                  },
                ],
              },
            },
          ],
        },
        {
          choices: [
            {
              delta: {
                tool_calls: [{ index: 0, function: { arguments: 'R001"}' } }],
              },
            },
          ],
        },
        { choices: [], usage: { prompt_tokens: 30, completion_tokens: 10 } },
      ];
      return new Response(
        chunks.map((c) => "data: " + JSON.stringify(c) + "\n\n").join("") +
          "data: [DONE]\n\n",
        { headers: { "content-type": "text/event-stream" } },
      );
    },
  );
  const plan = await provider(
    ctx,
    definitions,
    AbortSignal.timeout(2000),
    (m) => metered.push(m),
  );
  assert.deepEqual(plan, { name: "get_menu", args: { restaurant_id: "R001" } });
  assert.deepEqual(metered, [usage(30, 10)]);
  const old = [
    config.GENIE_INPUT_USD_PER_MILLION,
    config.GENIE_OUTPUT_USD_PER_MILLION,
  ];
  try {
    config.GENIE_INPUT_USD_PER_MILLION = 1;
    config.GENIE_OUTPUT_USD_PER_MILLION = 2;
    assert.equal(usage(30, 10).estimatedUsd, 0.00005);
    config.GENIE_INPUT_USD_PER_MILLION = undefined;
    assert.equal(usage(30, 10).estimatedUsd, null);
  } finally {
    [config.GENIE_INPUT_USD_PER_MILLION, config.GENIE_OUTPUT_USD_PER_MILLION] =
      old;
  }
});
test("mock provider 429, unavailable models and missing credentials yield sanitized errors without retries", async () => {
  for (const [status, code] of [
    [429, "PROVIDER_RATE_LIMITED"],
    [404, "MODEL_UNAVAILABLE"],
    [500, "PROVIDER_UNAVAILABLE"],
    [0, "PROVIDER_NOT_CONFIGURED"],
  ] as const) {
    let attempts = 0;
    const provider = providerAdapter(
      () => (status ? "test-placeholder" : undefined),
      async () => {
        attempts++;
        return new Response("sensitive error detail", { status });
      },
    );
    await assert.rejects(
      provider(ctx, definitions, AbortSignal.timeout(2000), () => {}),
      { message: code },
    );
    assert.equal(attempts, status ? 1 : 0);
  }
});

test("the initial provider schema only offers grounded meal and heat preferences", async () => {
  const search = {
    name: "search_restaurants",
    inputSchema: {
      type: "object" as const,
      properties: {
        dish_name: { type: "string" },
        cuisine: { type: "string" },
        min_spice_level: { type: "integer" },
        diet: { type: "string" },
      },
    },
  };
  const observed: string[][] = [];
  const provider = providerAdapter(
    () => "test-placeholder",
    async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      observed.push(Object.keys(body.tools[0].function.parameters.properties));
      const call = {
        index: 0,
        function: {
          name: search.name,
          arguments: JSON.stringify({ mode: "suggest", quantity: 1 }),
        },
      };
      const chunk = { choices: [{ delta: { tool_calls: [call] } }] };
      return new Response(
        "data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n",
        {
          headers: { "content-type": "text/event-stream" },
        },
      );
    },
  );
  for (const text of [
    "Suggest a vegetarian breakfast",
    "Suggest spicy Chinese noodles",
  ]) {
    await provider(
      { ...ctx, text, cart: { items: [] } },
      [search],
      AbortSignal.timeout(2000),
      () => {},
    );
  }
  assert.deepEqual(observed[0], ["diet", "mode", "quantity"]);
  assert.deepEqual(observed[1], [
    ...Object.keys(search.inputSchema.properties),
    "mode",
    "quantity",
  ]);
});

test("Groq HTTP and streamed tool rejections regenerate one plan without replaying untrusted output", async () => {
  for (const streamed of [false, true]) {
    let attempts = 0;
    const provider = providerAdapter(
      () => "test-placeholder",
      async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        assert.equal(body.tool_choice, "required");
        assert.equal(body.parallel_tool_calls, false);
        assert(!JSON.stringify(body).includes("private-detail"));
        if (++attempts === 1) {
          const failure = {
            error: {
              code: "tool_use_failed",
              type: "invalid_request_error",
              message: "private-detail",
            },
          };
          return streamed
            ? sse(failure)
            : Response.json(failure, { status: 400 });
        }
        assert.match(
          body.messages[0].content,
          /previous tool output was rejected/,
        );
        return sse({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    function: {
                      name: "get_menu",
                      arguments: '{"restaurant_id":"R001"}',
                    },
                  },
                ],
              },
            },
          ],
        });
      },
    );
    assert.deepEqual(
      await provider(ctx, definitions, AbortSignal.timeout(3000), () => {}),
      { name: "get_menu", args: { restaurant_id: "R001" } },
    );
    assert.equal(attempts, 2);
  }
});

function sse(chunk: unknown) {
  return new Response(
    "data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );
}

test("repeated tool rejection stops at two attempts and cancellation or unrelated errors never retry", async () => {
  for (const [status, code, abort, expected, limit] of [
    [400, "tool_use_failed", false, "INVALID_PLAN", 2],
    [400, "bad_request", false, "MODEL_UNAVAILABLE", 1],
    [401, "invalid_api_key", false, "PROVIDER_UNAVAILABLE", 1],
    [429, "rate_limit_exceeded", false, "PROVIDER_RATE_LIMITED", 1],
    [400, "tool_use_failed", true, "TIMEOUT", 1],
  ] as const) {
    let attempts = 0;
    const ctrl = new AbortController();
    const provider = providerAdapter(
      () => "test-placeholder",
      async () => {
        attempts++;
        if (abort) ctrl.abort();
        return Response.json(
          { error: { code, message: "private-detail" } },
          { status },
        );
      },
    );
    await assert.rejects(
      provider(ctx, definitions, ctrl.signal, () => {}),
      { message: expected },
    );
    assert.equal(attempts, limit);
  }
});
