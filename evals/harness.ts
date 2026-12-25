import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { AsyncLocalStorage } from "node:async_hooks";
import { channel } from "node:diagnostics_channel";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import type {
  Preferences,
  ChatEvent,
  ChatState,
  Meter,
  ToolName,
} from "@twiggy/shared";
import { app } from "../apps/api/src/app.js";
import { seedCatalog } from "../apps/api/src/catalog.js";
import { config } from "../apps/api/src/config.js";
import { Order, User, Cart } from "../apps/api/src/models.js";
import { digest } from "../apps/api/src/safety.js";
import {
  providerAdapter,
  model,
  providerKey,
  type Provider,
} from "../apps/api/src/genie/provider.js";
import { loadDataset } from "../apps/api/src/dataset.js";
import { searchFields } from "./diagnostics.js";

export const dataset = loadDataset();
if (config.GENIE_PROVIDER === "groq" && model === "openai/gpt-oss-120b") {
  config.GENIE_INPUT_USD_PER_MILLION ??= 0.33;
  config.GENIE_OUTPUT_USD_PER_MILLION ??= 0.71;
}
export const settings = {
  model,
  provider: config.GENIE_PROVIDER,
  timeoutMs: config.GENIE_TIMEOUT_MS,
  steps: config.GENIE_MAX_STEPS,
  inputRate: config.GENIE_INPUT_USD_PER_MILLION,
  outputRate: config.GENIE_OUTPUT_USD_PER_MILLION,
};
type Trace = {
  tools: { name: ToolName; ms: number }[];
  llm: {
    ms: number;
    tool?: string;
    searchFields?: string[];
    usage?: Meter;
    contextChars: number;
  }[];
};
const traces = new Map<string, Trace>();
const scope = new AsyncLocalStorage<Trace>();
const liveProvider = providerAdapter(providerKey, async (input, init) => {
  const response = await fetch(input, init);
  const headers = response.headers;
  const remaining = headers.get("x-ratelimit-remaining-requests");
  const tokens = headers.get("x-ratelimit-remaining-tokens");
  if (remaining && /^\d+$/.test(remaining) && tokens && /^\d+$/.test(tokens))
    console.log(
      "Quota headers: requests",
      Number(remaining),
      "tokens",
      Number(tokens),
    );
  return response;
});
const timed: Provider = async (ctx, tools, signal, meter) => {
  const start = performance.now(),
    entry: Trace["llm"][number] = {
      ms: 0,
      contextChars: JSON.stringify(ctx).length,
    };
  scope.getStore()?.llm.push(entry);
  try {
    const action = await liveProvider(ctx, tools, signal, (m) => {
      entry.usage = m;
      meter(m);
    });
    entry.tool = tools.find((t) => t.name === action.name)?.name ?? "unknown";
    if (entry.tool === "search_restaurants")
      entry.searchFields = searchFields(action.args);
    return action;
  } finally {
    entry.ms = Math.round(performance.now() - start);
  }
};
const observe = (value: unknown) =>
  scope.getStore()?.tools.push(value as Trace["tools"][number]);
export async function lab(live = true) {
  if (live && !providerKey()) throw new Error("Provider key missing");
  const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const server = createServer((req, res) => {
    const trace = traces.get(String(req.headers["x-run"]));
    if (trace) scope.run(trace, () => app(req, res));
    else app(req, res);
  });
  app.locals.genieProvider = timed;
  channel("twiggy.tool").subscribe(observe);
  const close = async () => {
    channel("twiggy.tool").unsubscribe(observe);
    server.close();
    await mongoose.disconnect();
    await db.stop();
  };
  try {
    await mongoose.connect(db.getUri());
    await seedCatalog();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error();
    return { base: "http://127.0.0.1:" + addr.port, close };
  } catch {
    await close();
    throw Error("Isolated database startup failed");
  }
}
export async function actor(base: string, profile: Preferences) {
  const auth = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!auth.ok) throw Error("Identity unavailable");
  const { token } = await auth.json();
  // In-process fixture only. Never expose a public bearer-to-session exchange.
  const session = randomBytes(32).toString("base64url");
  const user = await User.findOneAndUpdate(
    { tokenHash: digest(token), syntheticAddress: true },
    {
      $set: {
        sessionHash: digest(session),
        sessionExpiresAt: new Date(Date.now() + 3600000),
      },
    },
    { returnDocument: "after" },
  ).orFail();
  const owner = { userId: user._id };
  const request = async (path: string, body?: unknown, key = "") => {
    const res = await fetch(base + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Cookie: "twiggy=" + session,
        "Content-Type": "application/json",
        "x-run": key,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.GENIE_TIMEOUT_MS + 10000),
    });
    if (!res.ok) throw Error("HTTP " + res.status);
    return res;
  };
  let state: ChatState = await (await request("genie")).json();
  async function turn(text: string) {
    const key = randomBytes(12).toString("hex"),
      trace: Trace = { tools: [], llm: [] };
    traces.set(key, trace);
    const start = performance.now();
    let events: ChatEvent[] = [];
    try {
      const response = await request(
        "genie/turn",
        {
          conversationId: state.conversationId,
          revision: state.revision,
          text,
        },
        key,
      );
      events = (await response.text())
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));
    } catch {
      /* reconcile persisted writes without repeating this operation */
    } finally {
      traces.delete(key);
    }
    const ms = Math.round(performance.now() - start);
    const end = events.find((e) => e.type === "message_end");
    if (end) state = { ...end.state, messages: [] };
    const [cart, orders, account] = await Promise.all([
      Cart.findOne(owner).lean(),
      Order.find(owner).lean(),
      User.findById(user._id).lean(),
    ]);
    const lines = (
      items: { dish_id: string; quantity: number; price?: number | null }[],
    ) =>
      items.map(({ dish_id, quantity, price }) => ({
        dish_id,
        quantity,
        price,
      }));
    return {
      text,
      ms,
      ...trace,
      response: events
        .flatMap((e) => (e.type === "text_delta" ? [e.text] : []))
        .join(""),
      error:
        events.find((e) => e.type === "error")?.code ??
        (!end ? "STREAM_FAILED" : undefined),
      calls: events.flatMap((e) => (e.type === "tool_start" ? [e.name] : [])),
      clarification: events.some((e) => e.type === "clarification_required"),
      selection: events.find((e) => e.type === "selection")?.pick?.dish.id,
      stage: end?.state.stage,
      limits: end?.state.restrictions,
      preview: end?.state.preview,
      cart: lines(cart?.items ?? []),
      total: end?.state.cart?.total,
      eta: end?.state.cart?.eta_minutes,
      orders: orders.map((o) => ({
        total: o.total,
        status: o.status,
        items: lines(o.items),
      })),
      unchanged:
        !!account &&
        account.address?.line === user.address?.line &&
        account.revision === user.revision &&
        account.budget === user.budget &&
        account.diet === user.diet &&
        String(account.allergens) === String(user.allergens),
    };
  }
  return { token, user, owner, turn, request };
}
export type Turn = Awaited<
  ReturnType<Awaited<ReturnType<typeof actor>>["turn"]>
>;
