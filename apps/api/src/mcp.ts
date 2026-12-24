import { resolveGrant } from "./genie/delegation.js";
import type { Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  SUPPORTED_PROTOCOL_VERSIONS,
  ToolSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { tools, mutation } from "@twiggy/shared";
import { z } from "zod";
import { bearerUser, origins } from "./auth.js";
import { config } from "./config.js";
import { call, failure } from "./mcp-tools.js";

// Publish the same discriminated operation requirements used by REST.
// Only add can omit op. Keep top-level properties for simple form clients.
const operations = mutation.options.map((branch) => {
  const schema = z.toJSONSchema(branch, { target: "draft-7", io: "input" });
  if (branch.shape.op.value === "add")
    schema.required = schema.required?.filter((field) => field !== "op");
  return schema;
});
const catalog = Object.entries(tools).map(([name, t]) =>
  ToolSchema.parse({
    name,
    description: t.description,
    inputSchema: {
      ...z.toJSONSchema(t.input, { target: "draft-7", io: "input" }),
      ...(name === "add_to_cart" ? { oneOf: operations } : {}),
      type: "object" as const,
    },
    outputSchema: {
      ...z.toJSONSchema(t.output, { target: "draft-7" }),
      type: "object" as const,
    },
  }),
);
export const mcpLimit = rateLimit({
  windowMs: 60000,
  limit: 600,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "RATE_LIMITED" },
});
export async function handleMcp(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  if (req.headers.origin !== undefined && !origins.has(req.headers.origin)) {
    res.status(403).json({ error: "ORIGIN_DENIED" });
    return;
  }
  const delegated = await resolveGrant(req.headers.authorization);
  const user = delegated?.user ?? (await bearerUser(req));
  if (!user) {
    res.set("WWW-Authenticate", "Bearer").status(401).end();
    return;
  }
  if (req.method !== "POST") {
    res.set("Allow", "POST").status(405).end();
    return;
  }
  const version = req.get("mcp-protocol-version");
  if (
    req.get("mcp-session-id") !== undefined ||
    Array.isArray(req.body) ||
    (version !== undefined && !SUPPORTED_PROTOCOL_VERSIONS.includes(version))
  ) {
    res.status(400).json({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Invalid stateless MCP request" },
    });
    return;
  }
  if (
    req.body?.method === "tools/call" &&
    (!CallToolRequestSchema.safeParse(req.body).success ||
      req.body.params?.task !== undefined ||
      !["string", "number"].includes(typeof req.body.id))
  ) {
    res.status(400).json({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32602, message: "Invalid tool request" },
    });
    return;
  }
  const server = new Server(
    { name: "twiggy-genie", version: "0.4.0" },
    { capabilities: { tools: { listChanged: false } } },
  );
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: catalog }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => {
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), config.MCP_TIMEOUT_MS);
    const signal = AbortSignal.any([
      extra.signal,
      deadline.signal,
      ...(delegated ? [delegated.signal] : []),
    ]);
    const expired = new Promise<Awaited<ReturnType<typeof call>>>((resolve) => {
      signal.addEventListener("abort", () => resolve(failure("TIMEOUT")), {
        once: true,
      });
    });
    try {
      return await Promise.race([
        call(user, params.name, params.arguments ?? {}, signal),
        expired,
      ]);
    } finally {
      clearTimeout(timer);
    }
  });
  res.once("close", () => {
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
