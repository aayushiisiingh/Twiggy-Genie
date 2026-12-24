import { channel } from "node:diagnostics_channel";
import { z } from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  tools,
  type ToolName,
  type ToolOutput,
  type ChatEvent,
} from "@twiggy/shared";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { Identity } from "../ownership.js";
import { delegate } from "./delegation.js";
import { AgentError } from "./provider.js";
import { config } from "../config.js";
export type Emit = (e: ChatEvent) => void;
const allowed = new Set([
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
]);
const respond: Tool = {
  name: "respond",
  description:
    "Recommend one verified menu dish, or ask one clarifying question. Do not supply prose.",
  inputSchema: {
    type: "object",
    properties: {
      dish_id: { type: "string" },
      question: { type: "string", enum: ["dish", "target", "preference"] },
    },
    additionalProperties: false,
  },
};
export async function openTools(
  port: number,
  user: Identity,
  sessionHash: string,
  signal: AbortSignal,
  emit: Emit,
  revision?: number,
) {
  const grant = delegate(user, sessionHash, signal, revision);
  const client = new Client({ name: "twiggy-genie-web", version: "0.5.0" });
  const close = async () => {
    grant.revoke();
    await client.close();
  };
  try {
    const transport = new StreamableHTTPClientTransport(
      new URL("http://127.0.0.1:" + port + "/mcp"),
      {
        requestInit: {
          headers: { Authorization: "Bearer " + grant.token },
          redirect: "error",
        },
        fetch: (url, init) =>
          fetch(url, {
            ...init,
            signal: AbortSignal.any([
              signal,
              ...(init?.signal ? [init.signal] : []),
            ]),
          }),
      },
    );
    await client.connect(transport);
    const list = await client.listTools(undefined, { signal });
    if (!Object.keys(tools).every((n) => list.tools.some((t) => t.name === n)))
      throw new AgentError("MCP_UNAVAILABLE");
    const definitions = [
      ...list.tools.filter((t) => allowed.has(t.name)),
      respond,
    ];
    let count = 0;
    async function run<K extends ToolName>(
      name: K,
      args: Record<string, unknown> = {},
    ): Promise<ToolOutput<K>> {
      signal.throwIfAborted();
      if (++count > config.GENIE_MAX_STEPS) throw new AgentError("STEP_LIMIT");
      const parsed = tools[name].input.safeParse(args);
      if (!parsed.success) throw new AgentError("INVALID_PLAN");
      emit({ type: "tool_start", name });
      const start = performance.now();
      const result = await client
        .callTool({ name, arguments: parsed.data }, undefined, { signal })
        .finally(() =>
          channel("twiggy.tool").publish({
            name,
            ms: Math.round(performance.now() - start),
          }),
        );
      if (result.isError) {
        const content = result.content;
        const code =
          Array.isArray(content) && content[0]?.type === "text"
            ? JSON.parse(content[0].text)?.error?.code
            : null;
        const error =
          typeof code === "string" && /^[A-Z_]{1,60}$/.test(code)
            ? code
            : "TOOL_ERROR";
        emit({
          type: "tool_result",
          activity: { name, summary: error.replaceAll("_", " ").toLowerCase() },
        });
        const proposal = z
          .strictObject({
            total: z.int().positive(),
            budget: z.int().positive(),
          })
          .safeParse(result._meta?.proposal);
        throw new AgentError(
          error,
          proposal.success ? proposal.data : undefined,
        );
      }
      const data = tools[name].output.parse(result.structuredContent);
      const summary =
        "restaurants" in data
          ? data.total + " restaurants"
          : "dishes" in data
            ? data.total + " dishes"
            : "status" in data
              ? data.status.replaceAll("_", " ")
              : data.items.length + " lines · ₹" + data.total;
      emit({ type: "tool_result", activity: { name, summary } });
      return data as ToolOutput<K>;
    }
    return { run, definitions, close };
  } catch (e) {
    await close();
    throw e;
  }
}
export type Remote = Awaited<ReturnType<typeof openTools>>;
