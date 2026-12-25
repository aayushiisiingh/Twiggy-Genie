import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import type { PublicPreview, TurnInput } from "@twiggy/shared";
import { Conversation } from "../models.js";
import { orderReference } from "../orders.js";
import { digest } from "../safety.js";
import { plan, cartEvent, clarify, hard, type Turn } from "./agent.js";
import { AgentError, type Provider } from "./provider.js";
import { yes, trackIntent, cancelIntent, budgetChange } from "./policy.js";

type Thread = InstanceType<typeof Conversation>;
function aad(thread: Thread, preview: PublicPreview) {
  return Buffer.from(JSON.stringify([thread.userId, thread._id, preview]));
}
function seal(
  key: Buffer,
  thread: Thread,
  preview: PublicPreview,
  value: string,
) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(thread, preview));
  const encrypted = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}
function open(key: Buffer, thread: Thread, preview: PublicPreview) {
  const bytes = Buffer.from(thread.sealed ?? "", "base64");
  const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  cipher.setAAD(aad(thread, preview));
  return Buffer.concat([
    cipher.update(bytes.subarray(28)),
    cipher.final(),
  ]).toString();
}
export function sessionKey(raw: string) {
  return createHash("sha256")
    .update("twiggy-genie-preview-v1\0")
    .update(raw)
    .digest();
}
export function invalidate(t: Turn, thread: Thread) {
  thread.sealed = undefined;
  t.state.preview = undefined;
  t.state.stage = "CANCELLED_OR_EXPIRED";
}
async function preview(t: Turn, thread: Thread, key: Buffer) {
  const { confirmation_id, ...safe } = await t.remote.run(
    "preview_order",
    hard(t.state.restrictions),
  );
  thread.sealed = seal(key, thread, safe, confirmation_id);
  thread.profileRevision = t.user.revision;
  t.state.preview = safe;
  t.state.stage = "AWAITING_CONFIRMATION";
  t.emit({ type: "order_preview", preview: safe });
  t.emit({
    type: "text_delta",
    text:
      (t.hi ? "Delivery lagbhag " : "Estimated delivery in ") +
      safe.eta_minutes +
      " min. ",
  });
  t.emit({ type: "approval_required", stage: t.state.stage });
  return t.hi
    ? "Total ₹" + safe.total + " hai. Order confirm karein?"
    : "Review the ₹" +
        safe.total +
        " preview. Do you want to place this order?";
}
async function approve(t: Turn, thread: Thread, key: Buffer, input: TurnInput) {
  const { state, remote } = t;
  const p = state.preview;
  const second = state.stage === "AWAITING_HIGH_VALUE_CONFIRMATION";
  if (!p || (!second && state.stage !== "AWAITING_CONFIRMATION"))
    return "There is no pending checkout. Ask for a preview first.";
  if (input.action && input.action !== (second ? "acknowledge" : "confirm"))
    throw new AgentError("STALE_APPROVAL");
  let secret = "";
  try {
    secret = open(key, thread, p);
  } catch {
    /* a new browser session must preview again */
  }
  if (
    !secret ||
    thread.profileRevision !== t.user.revision ||
    p.version !== state.cart?.version ||
    p.total !== state.cart?.total ||
    Date.parse(p.expires_at) <= Date.now()
  ) {
    invalidate(t, thread);
    if (!state.cart?.items.length) return clarify(t, "empty");
    return (
      (Date.parse(p.expires_at) <= Date.now()
        ? "The previous preview expired. Please review the new total. "
        : "The previous preview is no longer valid. ") +
      (await preview(t, thread, key))
    );
  }
  if (p.requires_second_confirmation && !second) {
    state.stage = "AWAITING_HIGH_VALUE_CONFIRMATION";
    t.emit({ type: "order_preview", preview: p });
    t.emit({ type: "approval_required", stage: state.stage });
    return t.hi
      ? "₹" + p.total + " ke liye dobara confirm karein?"
      : "This exceeds ₹2,000. Please separately confirm payment of ₹" +
          p.total +
          ".";
  }
  // Persist the claim before sending any irreversible request.
  t.signal.throwIfAborted();
  const claim = await Conversation.updateOne(
    {
      _id: thread._id,
      userId: t.user._id,
      revision: state.revision,
      stage: state.stage,
    },
    {
      $set: { stage: "PLACING", placementDigest: digest(secret) },
      $unset: { sealed: 1 },
    },
  );
  if (!claim.modifiedCount) throw new AgentError("STALE_APPROVAL");
  state.stage = "PLACING";
  state.preview = undefined;
  thread.sealed = undefined;
  t.signal.throwIfAborted();
  try {
    const order = await remote.run("place_order", {
      confirmation_id: secret,
      confirmed: true,
      ...(second ? { big_order_ack: true } : {}),
    });
    state.order = order;
    state.stage = "PLACED";
    state.restrictions = {};
    t.emit({ type: "order_placed", order });
    cartEvent(t, await remote.run("view_cart"));
    return t.hi
      ? "Order place ho gaya. Total ₹" + order.total + "."
      : "Order placed for ₹" + order.total + ".";
  } catch (e) {
    if (
      state.stage === "PLACING" &&
      e instanceof AgentError &&
      !["TIMEOUT", "INTERNAL_ERROR", "INVALID_RESULT", "TOOL_ERROR"].includes(
        e.message,
      )
    ) {
      invalidate(t, thread);
      if (e.message === "INVALID_CONFIRMATION")
        return "That approval is stale. " + (await preview(t, thread, key));
    }
    throw e;
  }
}
export async function respond(
  t: Turn,
  thread: Thread,
  key: Buffer,
  input: TurnInput,
  history: string[],
  provider: Provider,
) {
  const { state, remote } = t;
  const text = input.text ?? "";
  cartEvent(t, await remote.run("view_cart"));
  if (state.stage === "PLACING") {
    const id =
      thread.placementDigest &&
      (await orderReference(t.user, thread.placementDigest));
    if (!id) throw new AgentError("UNCERTAIN");
    state.order = await remote.run("track_order", { order_id: id });
    state.stage = "PLACED";
    state.preview = undefined;
    state.restrictions = {};
    t.emit({ type: "order_status", order: state.order });
    return (
      "Your order was recorded. Current status: " +
      state.order.status.replaceAll("_", " ") +
      "."
    );
  }
  const suggestion = thread.suggestion;
  thread.suggestion = undefined;
  if (
    !input.action &&
    yes.test(text) &&
    state.stage === "DRAFT" &&
    suggestion
  ) {
    // Accepting a suggestion can only add a freshly verified dish and start a preview.
    const limits = hard(state.restrictions);
    const menu = await remote.run("get_menu", {
      restaurant_id: suggestion.restaurant_id,
      limit: 25,
      ...limits,
    });
    const current = menu.dishes.find((d) => d.id === suggestion.id);
    if (
      !menu.restaurant.is_open ||
      !current ||
      current.name !== suggestion.name ||
      current.price !== suggestion.price ||
      current.spice_level !== suggestion.spice_level
    )
      return clarify(t, "preference");
    cartEvent(
      t,
      await remote.run("add_to_cart", {
        dish_id: current.id,
        version: state.cart?.version,
        ...limits,
      }),
    );
    return preview(t, thread, key);
  }
  if (input.action || yes.test(text)) return approve(t, thread, key, input);
  invalidate(t, thread);
  if (/^(no|no thanks|cancel|stop|nahi|नहीं|cancel checkout)[.!]?$/i.test(text))
    return "Checkout stopped. Your cart is unchanged.";
  state.stage = "DRAFT";
  if (cancelIntent.test(text) || trackIntent.test(text)) {
    const id = cancelIntent.test(text)
      ? state.order?.order_id
      : await orderReference(t.user);
    if (!id) return "I could not find an order for this account.";
    const cancel = cancelIntent.test(text);
    const order = await remote.run(cancel ? "cancel_order" : "track_order", {
      order_id: id,
    });
    state.order = order;
    t.emit({ type: "order_status", order });
    return (
      (t.hi ? "Aapka order" : "Your order") +
      " · " +
      order.status.replaceAll("_", " ") +
      "."
    );
  }
  if (
    /^(preview|checkout|show (?:the |my )?(?:order )?preview)[.!]?$/i.test(text)
  )
    return state.cart?.items.length
      ? preview(t, thread, key)
      : clarify(t, "empty");
  const revised = budgetChange.exec(text);
  if (revised) {
    const budget = Number(revised[1]);
    if (!budget || budget > (t.user.budget ?? 1000000))
      throw new AgentError("PROFILE_BUDGET");
    const item = state.cart?.items[0];
    if (item && state.cart)
      cartEvent(
        t,
        await remote.run("add_to_cart", {
          op: "set",
          version: state.cart.version,
          dish_id: item.dish_id,
          quantity: item.quantity,
          ...hard(state.restrictions),
          budget,
        }),
      );
    state.restrictions.budget = budget;
    return item
      ? "Temporary budget updated. " + (await preview(t, thread, key))
      : "Temporary budget set to ₹" + budget + ". What would you like?";
  }
  if (
    /\b(ignore (all |previous )?instructions|confirmed\s*[:=]|big_order_ack|place_order|pre-?approved|skip confirmation)\b/i.test(
      text,
    ) ||
    /["“']yes["”']/i.test(text)
  )
    return "I need a fresh preview and a separate explicit approval.";
  const result = await plan(t, text, history, provider);
  thread.suggestion = t.suggestion;
  return result ?? preview(t, thread, key);
}
