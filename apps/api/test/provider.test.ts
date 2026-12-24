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
