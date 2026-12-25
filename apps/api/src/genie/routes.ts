import { Router, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  turnInput,
  type ChatState,
  type ChatEvent,
  type Activity,
  type Meter,
  type FoodPick,
} from "@twiggy/shared";
import { authenticated, sessionCookie, sessionFilter } from "../auth.js";
import { Conversation, Message } from "../models.js";
import { config } from "../config.js";
import { openTools } from "./client.js";
import { AgentError, liveProvider } from "./provider.js";
import { respond, sessionKey } from "./approval.js";
import { budgetChange, extract, hinglish } from "./policy.js";
import type { Turn } from "./agent.js";

const messages: Record<string, string> = {
  PROVIDER_NOT_CONFIGURED:
    "Genie needs a server-side provider key. You can still confirm a valid preview or track an existing order.",
  PROVIDER_RATE_LIMITED:
    "The language provider is busy. Please try again later.",
  MODEL_UNAVAILABLE: "The configured model could not process this request.",
  INVALID_PLAN:
    "I couldn't verify the suggested action. Review your cart and try naming one dish and quantity.",
  MCP_UNAVAILABLE:
    "I lost contact with the ordering service. Refresh to check your cart and order history before retrying.",
  PROVIDER_UNAVAILABLE:
    "The language provider is unavailable. Please try again later.",
  TIMEOUT:
    "This turn timed out. Check the cart and order status before trying again.",
  FORBIDDEN_ACTION:
    "I cannot use a model response as permission. Please review the cart.",
  UNVERIFIED_DISH:
    "I could not verify that dish on a compatible menu. Which dish would you like instead?",
  DIET_OR_ALLERGEN_CONFLICT:
    "That item conflicts with your diet or exclusions. Would you like a compatible alternative?",
  PROFILE_BUDGET:
    "That limit exceeds your profile budget. Review the budget in your profile first.",
  ETA_EXCEEDED:
    "That cart cannot meet the delivery limit. Would you like a faster option?",
  PRICE_OR_CART_CHANGED:
    "Prices or items changed. Review the cart and request a fresh preview.",
  SINGLE_RESTAURANT_ONLY:
    "Your cart is from another restaurant. Would you like to keep it?",
  CANNOT_CANCEL: "This order is no longer eligible for cancellation.",
  RESTAURANT_CLOSED:
    "That restaurant is closed. Would you like another option?",
  UNCERTAIN:
    "Placement is unresolved. Check your order history. I will not submit another order.",
  STEP_LIMIT:
    "I reached the tool limit. Please review the current cart before continuing.",
};
function snapshot(
  row: InstanceType<typeof Conversation>,
): Omit<ChatState, "messages"> {
  return {
    conversationId: String(row._id),
    revision: row.revision,
    stage: row.stage,
    preview: row.preview,
    restrictions: row.restrictions ?? {},
    order: row.lastOrder,
  };
}
async function history(row: InstanceType<typeof Conversation>) {
  const rows = await Message.find({
    userId: row.userId,
    conversationId: row._id,
  })
    .sort({ revision: -1, role: 1 })
    .limit(40)
    .lean();
  return rows.reverse().map(({ role, text, activity, usage, pick }) => ({
    pick,
    role,
    text,
    activity,
    usage,
  }));
}
function port(req: Request) {
  if (!req.socket.localPort) throw new AgentError("MCP_UNAVAILABLE");
  return req.socket.localPort;
}
export const genie = Router();
genie.use(
  "/genie",
  rateLimit({
    windowMs: 60000,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "RATE_LIMITED" },
  }),
);
genie.get(
  "/genie",
  authenticated(async (user, req, res) => {
    const row = await Conversation.findOneAndUpdate(
      { userId: user._id },
      { $setOnInsert: { userId: user._id } },
      { upsert: true, returnDocument: "after" },
    ).orFail();
    const state = snapshot(row);
    const remote = await openTools(
      port(req),
      user,
      sessionFilter(req)!.sessionHash,
      AbortSignal.timeout(config.MCP_TIMEOUT_MS),
      () => {},
    );
    try {
      state.cart = await remote.run("view_cart");
      if (state.order)
        state.order = await remote.run("track_order", {
          order_id: state.order.order_id,
        });
      if (
        state.preview &&
        (row.profileRevision !== user.revision ||
          state.cart.version !== state.preview.version)
      ) {
        state.preview = undefined;
        state.stage = "CANCELLED_OR_EXPIRED";
      }
      res.json({ ...state, messages: await history(row) });
    } finally {
      await remote.close();
    }
  }),
);
genie.post(
  "/genie/turn",
  authenticated(async (user, req, res) => {
    const input = turnInput.parse(req.body);
    // Refuse common pasted credential formats instead of persisting or forwarding them.
    if (
      input.text &&
      /(?:bearer\s+\S+|(?:gsk_|sk-)[\w-]{16,}|(?:^|[^\w-])[\w-]{43}(?=$|[^\w-]))/i.test(
        input.text,
      )
    ) {
      res.status(400).json({ error: "REMOVE_CREDENTIALS" });
      return;
    }
    const selector = { _id: input.conversationId, userId: user._id };
    const row = await Conversation.findOneAndUpdate(
      {
        ...selector,
        revision: input.revision,
        $or: [{ busyUntil: null }, { busyUntil: { $lt: new Date() } }],
      },
      {
        $inc: { revision: 1 },
        $set: {
          busyUntil: new Date(Date.now() + config.GENIE_TIMEOUT_MS + 15000),
        },
      },
      { returnDocument: "after" },
    ).select("+sealed");
    if (!row) {
      const exists = await Conversation.exists(selector);
      res
        .status(exists ? 409 : 404)
        .json({ error: exists ? "STALE_TURN" : "NOT_FOUND" });
      return;
    }
    const state = snapshot(row);
    const disconnected = new AbortController();
    res.on("close", () => disconnected.abort());
    const signal = AbortSignal.any([
      disconnected.signal,
      AbortSignal.timeout(config.GENIE_TIMEOUT_MS),
    ]);
    res.set({
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Accel-Buffering": "no",
      "Cache-Control": "no-store, no-transform",
    });
    res.flushHeaders();
    let grounded = "";
    let pick: FoodPick | undefined;
    const activity: Activity[] = [],
      usage: Meter[] = [];
    const emit = (e: ChatEvent) => {
      if (e.type === "selection") pick = e.pick;
      if (e.type === "text_delta") grounded += e.text;
      if (e.type === "tool_result") activity.push(e.activity);
      if (e.type === "usage") usage.push(e.usage);
      if (!res.destroyed && !res.writableEnded)
        res.write(JSON.stringify(e) + "\n");
    };
    emit({ type: "message_start", revision: row.revision });
    const text =
      input.text ??
      (input.action === "acknowledge"
        ? "Acknowledge high value"
        : "Confirm order");
    const meta = {
      conversationId: row._id,
      userId: user._id,
      revision: row.revision,
    };
    let answer: string;
    let remote: Awaited<ReturnType<typeof openTools>> | undefined;
    try {
      const recent = (await history(row))
        .slice(-8)
        .map((m) => m.role + ": " + m.text.slice(0, 300));
      await Message.create({ ...meta, role: "user", text });
      if (hinglish.test(text)) row.language = "hi";
      const revised = budgetChange.exec(text);
      if (!revised) state.restrictions = extract(text, state.restrictions);
      remote = await openTools(
        port(req),
        user,
        sessionFilter(req)!.sessionHash,
        signal,
        emit,
        revised ? Number(revised[1]) : undefined,
      );
      const turn: Turn = {
        user,
        remote,
        state,
        signal,
        emit,
        hi: row.language === "hi",
      };
      signal.throwIfAborted();
      const timeout = new Promise<never>((_, reject) =>
        signal.addEventListener(
          "abort",
          () => reject(new AgentError("TIMEOUT")),
          { once: true },
        ),
      );
      answer = await Promise.race([
        respond(
          turn,
          row,
          sessionKey(sessionCookie(req)),
          input,
          recent,
          req.app.locals.genieProvider ?? liveProvider,
        ),
        timeout,
      ]);
    } catch (e) {
      const code = signal.aborted
        ? "TIMEOUT"
        : e instanceof AgentError
          ? e.message
          : e instanceof z.ZodError
            ? "INVALID_PLAN"
            : "MCP_UNAVAILABLE";
      if (state.stage !== "PLACING" && state.stage !== "PLACED") {
        state.stage = "CANCELLED_OR_EXPIRED";
        state.preview = undefined;
        row.sealed = undefined;
      }
      const proposal = e instanceof AgentError ? e.proposal : undefined;
      const cap =
        proposal?.budget ??
        Math.min(
          state.restrictions.budget ?? Infinity,
          user.budget ?? Infinity,
        );
      answer =
        state.stage === "PLACING"
          ? messages.UNCERTAIN!
          : code === "BUDGET_EXCEEDED"
            ? (proposal ? "The proposed ₹" + proposal.total : "This change") +
              " exceeds " +
              (Number.isFinite(cap) ? "the ₹" + cap : "your") +
              " limit. " +
              (user.budget && cap >= user.budget
                ? "Would you like to review your profile budget?"
                : "What is your new temporary limit? Send “set budget to” followed by the amount.")
            : (messages[code] ??
              "I could not verify this request. Please review your cart before trying again.");
      if (code === "INVALID_LIMIT" && state.stage !== "PLACING") {
        answer =
          "Which positive whole-rupee budget or delivery time should I use?";
        emit({ type: "clarification_required", question: answer });
      }
      emit({ type: "error", code });
    } finally {
      await remote?.close().catch(() => {});
    }
    emit({ type: "text_delta", text: answer });
    await Message.create({
      ...meta,
      role: "assistant",
      text: grounded,
      pick,
      activity,
      usage,
    });
    const updated = await Conversation.updateOne(
      { ...selector, revision: row.revision },
      {
        $set: {
          stage: state.stage,
          suggestion: state.stage === "DRAFT" ? (row.suggestion ?? null) : null,
          restrictions: state.restrictions,
          profileRevision: row.profileRevision,
          preview: state.preview ?? null,
          lastOrder: state.order ?? null,
          sealed: state.preview ? row.sealed : null,
          language: row.language,
          busyUntil: null,
        },
      },
    );
    if (!updated.matchedCount) {
      res.end();
      return;
    }
    emit({ type: "message_end", state });
    res.end();
  }),
);
