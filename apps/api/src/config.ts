import "dotenv/config";
import { z } from "zod";
export const defaultGroqModel = "openai/gpt-oss-120b";
export const config = z
  .object({
    MONGODB_URI: z
      .string()
      .regex(/^mongodb(\+srv)?:\/\//)
      // A cluster-only URI silently selects the driver's default database.
      .refine(
        (uri) =>
          process.env.NODE_ENV !== "production" ||
          /^mongodb(?:\+srv)?:\/\/[^/?#]+\/[^/?#\s]+(?:\?|$)/.test(uri),
        "Production MONGODB_URI must include an explicit database name",
      )
      .default("mongodb://127.0.0.1:27017/twiggy_genie?directConnection=true"),
    ORDER_STEP_MS: z.coerce
      .number()
      .int()
      .min(100)
      .max(86400000)
      .default(30000),
    MCP_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(15000),
    GENIE_PROVIDER: z.enum(["groq", "openrouter"]).default("groq"),
    GENIE_MODEL: z.string().min(1).optional(),
    GENIE_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(500)
      .max(120000)
      .default(45000),
    GENIE_MAX_STEPS: z.coerce.number().int().min(4).max(20).default(10),
    GENIE_INPUT_USD_PER_MILLION: z.preprocess(
      (v) => (v === "" ? undefined : v),
      z.coerce.number().nonnegative().optional(),
    ),
    GENIE_OUTPUT_USD_PER_MILLION: z.preprocess(
      (v) => (v === "" ? undefined : v),
      z.coerce.number().nonnegative().optional(),
    ),
    WEB_ORIGIN: z
      .url()
      .refine(
        (s) => new URL(s).origin === s,
        "Use an exact origin without path or trailing slash",
      )
      .optional(),
    BIND_HOST: z.enum(["127.0.0.1", "0.0.0.0"]).default("127.0.0.1"),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  })
  .parse({
    ...process.env,
    WEB_ORIGIN:
      process.env.WEB_ORIGIN ??
      (process.env.RENDER === "true"
        ? process.env.RENDER_EXTERNAL_URL
        : undefined),
  });
