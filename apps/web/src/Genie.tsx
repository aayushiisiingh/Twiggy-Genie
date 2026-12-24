import { api, Food, Button, Card, Dialog, DishCard, Mark, Notice } from "./ui";
import { Voice } from "./Voice";
import { Cart, type Basket } from "./Cart";
import { Discover, Picks, type Edit } from "./Discover";
import { Timeline } from "./Orders";
import { ArrowUp, ShoppingBag, MapPin, ArrowUpRight } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import type {
  ChatState,
  SessionProfile,
  ChatEvent,
  ChatMessage,
  TurnInput,
  ToolOutput,
  ToolName,
} from "@twiggy/shared";

const labels: Record<ToolName, string> = {
  search_restaurants: "Search restaurants",
  get_menu: "Check menu",
  add_to_cart: "Edit cart",
  view_cart: "Read cart",
  preview_order: "Check order",
  place_order: "Place order",
  track_order: "Track delivery",
  cancel_order: "Cancel order",
};
function Lines({ cart }: { cart: ToolOutput<"view_cart"> }) {
  return (
    <div className="mt-3 space-y-3 text-sm">
      {!cart.items.length && <p>Your cart is empty.</p>}
      {cart.items.map((i) => (
        <div key={i.dish_id} className="flex justify-between gap-2">
          <div>
            {i.quantity} × {i.name}
            <div className="text-xs text-stone-500">₹{i.price} each</div>
          </div>
          <span>₹{i.line_total}</span>
        </div>
      ))}
      <div className="border-t border-stone-200 pt-3">
        Delivery ₹{cart.delivery_fee} · Tax ₹{cart.tax}
      </div>
      <div className="flex justify-between font-bold">
        <span>Total (INR)</span>
        <span>₹{cart.total}</span>
      </div>
      {cart.eta_minutes !== null && (
        <div>Estimated delivery · {cart.eta_minutes} min</div>
      )}
    </div>
  );
}
function Bubble({ message }: { message: ChatMessage }) {
  const mine = message.role === "user";
  return (
    <article
      className={
        mine
          ? "ml-auto max-w-[88%] rounded-2xl rounded-br-sm bg-stone-900 px-4 py-3 text-white"
          : "mr-auto max-w-[96%] rounded-2xl rounded-bl-sm bg-orange-50 p-4"
      }
    >
      {message.activity.length > 0 && (
        <details className="mb-2 text-xs text-stone-600">
          <summary className="cursor-pointer font-medium">
            {message.activity.length} tool calls
          </summary>
          {message.activity.map((a, i) => (
            <div key={i} className="mt-1">
              {labels[a.name]} · {a.summary}
            </div>
          ))}
        </details>
      )}
      <div className="whitespace-pre-wrap break-words">{message.text}</div>
      {message.pick && (
        <>
          <DishCard pick={message.pick} />
          <small>Illustrative image · Details at time of request</small>
        </>
      )}
    </article>
  );
}
const blank: ChatMessage = {
  role: "assistant",
  text: "",
  activity: [],
  usage: [],
};
function showLatest(thread: HTMLElement) {
  const preview = thread.querySelector<HTMLElement>(".review");
  // Start a long checkout at its heading so the user can review every line.
  thread.scrollTop = preview ? preview.offsetTop - 8 : thread.scrollHeight;
}
export function Genie({
  user,
  discover,
  chat,
  draft,
}: {
  user: SessionProfile;
  discover: boolean;
  chat: () => void;
  draft: string;
}) {
  const [generation, delivered] = useState(0);
  const [cart, basket] = useState<Basket>(),
    [drawer, open] = useState(false),
    [recording, record] = useState(false),
    [warning, notify] = useState(""),
    [now, time] = useState(Date.now);
  const epoch = useRef(0);
  const mutating = useRef(false);
  const [state, set] = useState<ChatState>();
  const [input, write] = useState(draft);
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [working, work] = useState("");
  const controller = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  async function load(signal?: AbortSignal, full = true) {
    if (controller.current || mutating.current) return;
    const id = ++epoch.current;
    try {
      const fresh = await api<Basket>("cart", "GET", undefined, signal);
      if (id !== epoch.current) return;
      basket(fresh);
      if (fresh.blocked) {
        fail("Resolve the blocked cart before continuing.");
        return;
      }
      if (!full && fresh.version === cart?.version) return;
      const data = await api<ChatState>("genie", "GET", undefined, signal);
      if (id !== epoch.current) return;
      set(data);
      fail("");
    } catch {
      if (!signal?.aborted && id === epoch.current)
        fail("Unable to refresh. Check your session and reload.");
    }
  }
  const edit: Edit = async (body, pick) => {
    if (!cart || controller.current || mutating.current) return;
    mutating.current = true;
    ++epoch.current;
    lock(true);
    notify("");
    try {
      const {
        min_spice_level: _a,
        max_spice_level: _b,
        ...limits
      } = state?.restrictions ?? {};
      const updated = await api<Basket>(
        pick ? "picks" : "cart",
        pick ? "POST" : "PATCH",
        pick
          ? body
          : {
              ...(body.op === "clear" ? {} : limits),
              ...body,
              version: cart.version,
            },
      );
      basket(updated);
      set((s) => (s ? { ...s, preview: undefined } : s));
      notify(
        updated.items.length
          ? "Cart updated. Review before ordering."
          : "Cart cleared.",
      );
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      notify(
        (
          {
            BUDGET_EXCEEDED: "This would exceed your budget.",
            SINGLE_RESTAURANT_ONLY:
              "Remove the other restaurant’s items first.",
            STALE_CART: "Cart changed. Check quantities and try again.",
            PRICE_OR_CART_CHANGED:
              "This selection changed. Review the current menu.",
          } as Record<string, string>
        )[code] ??
          "Could not update this cart. Check your preferences and try again.",
      );
    } finally {
      mutating.current = false;
      await load();
      lock(false);
    }
  };
  useEffect(() => {
    const initial = new AbortController();
    void load(initial.signal);
    return () => {
      ++epoch.current;
      initial.abort();
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    const poll = () => {
      if (!document.hidden) void load(undefined, false);
    };
    const timer = setInterval(poll, 6500);
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [cart?.version]);
  useEffect(() => {
    if (!state?.preview) return;
    time(Date.now());
    const timer = setInterval(() => time(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state?.preview]);
  useEffect(() => {
    const node = bottom.current?.parentElement;
    if (node) showLatest(node);
  }, [state?.messages, working, discover, state?.preview]);
  function event(e: ChatEvent) {
    if (e.type === "cart_updated" && e.cart.version !== cart?.version) {
      const id = epoch.current;
      void api<Basket>("cart")
        .then((next) => {
          if (id === epoch.current)
            basket((current) =>
              !current || next.version >= current.version ? next : current,
            );
        })
        .catch(() => {
          /* Full refresh follows message_end. */
        });
    }
    if (e.type === "tool_start") work(labels[e.name]);
    if (e.type === "tool_result") work("");
    set((s) => {
      if (!s) return s;
      if (e.type === "message_end")
        return { ...s, preview: undefined, ...e.state };
      if (e.type === "cart_updated") return { ...s, cart: e.cart };
      if (e.type === "order_preview") return { ...s, preview: e.preview };
      if (e.type === "order_placed" || e.type === "order_status")
        return { ...s, order: e.order };
      const last = s.messages.at(-1)!;
      if (e.type === "selection")
        return {
          ...s,
          messages: [...s.messages.slice(0, -1), { ...last, pick: e.pick }],
        };
      if (e.type === "tool_result" || e.type === "text_delta") {
        const update =
          e.type === "tool_result"
            ? { ...last, activity: [...last.activity, e.activity] }
            : { ...last, text: last.text + e.text };
        return { ...s, messages: [...s.messages.slice(0, -1), update] };
      }
      return s;
    });
  }
  async function send(text: string, action?: TurnInput["action"]) {
    if (
      !state ||
      recording ||
      busy ||
      error ||
      controller.current ||
      (!text.trim() && !action)
    )
      return;
    ++epoch.current;
    notify("");
    const abort = new AbortController();
    controller.current = abort;
    lock(true);
    write("");
    fail("");
    work("Thinking…");
    set({
      ...state,
      preview: undefined,
      messages: [...state.messages, { ...blank, role: "user", text }, blank],
    });
    try {
      const res = await fetch("/api/genie/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abort.signal,
        body: JSON.stringify({
          conversationId: state.conversationId,
          revision: state.revision,
          ...(action ? { action } : { text }),
        }),
      });
      if (!res.ok || !res.body) throw new Error();
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "",
        ended = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          const e = JSON.parse(line) as ChatEvent;
          event(e);
          if (e.type === "message_end") ended = true;
        }
      }
      if (!ended) throw new Error();
    } catch {
      if (!abort.signal.aborted)
        fail(
          "This turn did not finish. Reload to check your cart and order before continuing.",
        );
    } finally {
      controller.current = null;
      if (!abort.signal.aborted) void load();
      lock(false);
      work("");
    }
  }
  const p =
      !cart?.blocked &&
      state?.preview?.version === cart?.version &&
      state?.preview?.total === cart?.total
        ? state?.preview
        : undefined,
    high = state?.stage === "AWAITING_HIGH_VALUE_CONFIRMATION";
  const expired = p && Date.parse(p.expires_at) <= now;
  const review = () => {
    open(false);
    chat();
    if (!p) void send("Preview");
    else {
      const thread = bottom.current?.parentElement;
      if (thread) showLatest(thread);
      thread?.scrollIntoView({ block: "nearest" });
    }
  };
  const panel = (
    <Cart
      cart={cart}
      edit={edit}
      busy={
        busy ||
        recording ||
        state?.stage === "PLACING" ||
        (!state && !cart?.blocked)
      }
      profile={user}
      preview={p}
      refresh={() => void load()}
      review={review}
    />
  );
  const status = (
    <>
      {" "}
      {error && (
        <Notice bad>
          {error}{" "}
          <button className="link" onClick={() => void load()}>
            Reload
          </button>
        </Notice>
      )}
      {warning && (
        <Notice>
          {warning}{" "}
          <button className="link" onClick={() => notify("")}>
            Dismiss
          </button>
        </Notice>
      )}
    </>
  );
  return (
    <div className="workspace">
      <div className="min-w-0">
        <div className="spread mobile-cart">
          <small>
            <MapPin />
            {user.city}
          </small>
          <Button disabled={busy} onClick={() => open(true)}>
            <ShoppingBag />
            Cart · ₹{cart?.total ?? 0}
          </Button>
        </div>
        {status}
        {discover ? (
          <Discover
            edit={edit}
            busy={
              busy || !cart || !state || !!error || state.stage === "PLACING"
            }
            city={user.city}
          />
        ) : (
          <>
            <Card className="chat">
              <div className="spread chathead">
                <h2 className="row">
                  <Mark /> Genie
                </h2>
                <small>Simulated orders</small>
              </div>
              <div
                className="thread"
                role="log"
                aria-live="polite"
                aria-label="Conversation"
              >
                {!state?.messages.length && (
                  <div className="welcome">
                    <Mark />
                    <h1>What are you craving?</h1>
                    <p>Tell me your mood, budget or delivery time.</p>
                    <div className="prompts">
                      {[
                        "Something spicy under ₹300",
                        "Veg lunch in 30 minutes",
                        "A dessert under ₹150",
                      ].map((text, i) => {
                        return (
                          <Button
                            className="outline"
                            key={text}
                            disabled={busy || recording}
                            onClick={() => write(text)}
                          >
                            <Food name={["Paneer", "biryani", "cake"][i]!} />
                            <span>{text}</span>
                            <ArrowUpRight />
                          </Button>
                        );
                      })}
                    </div>
                    <small>Example requests · Food illustrations</small>
                  </div>
                )}
                {state?.messages.map((m, i) => (
                  <Bubble key={i} message={m} />
                ))}
                {working && <p role="status">{working}</p>}
                {state?.stage === "PLACING" && (
                  <Notice bad>
                    Placement unresolved. Check your orders before continuing.
                  </Notice>
                )}
                {p && (
                  <section className="review rounded-2xl border border-orange-300 p-4">
                    <h2 className="font-bold">
                      {high
                        ? "Second confirmation required"
                        : "Review your order"}
                    </h2>
                    <strong className="mt-3 block">
                      {cart?.restaurant_name}
                    </strong>
                    <Lines cart={p} />
                    <p>
                      <MapPin size={16} className="inline" />{" "}
                      {cart?.address?.line ?? user.address.line},{" "}
                      {cart?.city ?? user.city}
                    </p>
                    <small>
                      Expires {new Date(p.expires_at).toLocaleTimeString()}
                    </small>
                    {high && (
                      <p className="font-semibold">
                        This order exceeds ₹2,000. Confirm the full amount
                        again.
                      </p>
                    )}
                    <button
                      disabled={busy || !!error || recording}
                      className="primary"
                      onClick={() =>
                        expired
                          ? void send("Preview")
                          : void send(
                              (high ? "Acknowledge " : "Confirm ") +
                                "₹" +
                                p.total,
                              high ? "acknowledge" : "confirm",
                            )
                      }
                    >
                      {expired
                        ? "Refresh expired preview"
                        : high
                          ? "Acknowledge"
                          : "Confirm order"}{" "}
                      · ₹{p.total}
                    </button>
                    <button
                      className="link mt-2"
                      disabled={busy || recording}
                      onClick={() => void send("No")}
                    >
                      Keep editing
                    </button>
                  </section>
                )}

                {!p && state?.order && (
                  <Card>
                    <Timeline
                      onDelivered={() => delivered((g) => g + 1)}
                      key={state.order.order_id}
                      order={state.order}
                      eta={state.order.eta_minutes}
                    />
                    <Button
                      className="plain"
                      disabled={busy || recording}
                      onClick={() => void send("Where is my order?")}
                    >
                      Track order
                    </Button>
                  </Card>
                )}
                <div ref={bottom} />
              </div>
              <form
                className="composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(input);
                }}
              >
                <div className="row">
                  <textarea
                    aria-label="Message Genie"
                    maxLength={1200}
                    rows={2}
                    placeholder="Message Genie in English, Hindi or Hinglish…"
                    value={input}
                    disabled={recording}
                    onChange={(e) => write(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  <Button
                    type="submit"
                    aria-label="Send"
                    disabled={
                      !state || busy || recording || !!error || !input.trim()
                    }
                  >
                    <ArrowUp />
                  </Button>
                </div>
                <Voice
                  reply={
                    state?.messages.at(-1)?.role === "assistant"
                      ? state.messages.at(-1)!.text
                      : ""
                  }
                  record={record}
                  active={recording}
                  write={write}
                  busy={busy}
                />
              </form>
            </Card>
            {cart && state && (
              <section className="ideas">
                <Picks
                  key={generation}
                  version={cart.version}
                  revision={state.revision}
                  edit={edit}
                  busy={
                    busy || recording || !!error || state.stage === "PLACING"
                  }
                />
                <small>
                  Photos are illustrative. Suggestions use your current
                  preferences.
                </small>
              </section>
            )}
          </>
        )}
      </div>
      <aside>
        <Card>{panel}</Card>
      </aside>
      {drawer && (
        <Dialog title="Cart details" close={() => open(false)}>
          {status}
          {panel}
        </Dialog>
      )}
    </div>
  );
}
