# Twiggy Genie architecture

[System diagram](#system-diagram) · [Data model](#storage-and-consistency) · [Design trade-offs](#design-trade-offs)

## Runtime boundaries

- `apps/web` is a React, Vite and Tailwind account and chat shell. In development the Vite proxy forwards /api, /mcp, /health and /ready. Signup collects credentials and preferences in two steps with one final submission. Browser JavaScript stores no persistent credential.
- `apps/api` runs Express, Mongoose and the official TypeScript MCP SDK in one process. Each authenticated MCP POST gets a stateless Streamable HTTP transport and server. Closing the response disposes the server. GET and DELETE return 405 for authenticated clients.
- `packages/shared` owns Zod schemas, tool input and output types, dataset enums and profile validation. The SDK publishes the same schemas that tests parse. The MCP adapter validates inputs before dispatch and validates public projections before serialization.
- MongoDB stores the catalog and per-user state. Compose runs just MongoDB. Local Node processes run both workspaces.

## Identity and ownership

The [auth router](apps/api/src/auth.ts) accepts web sessions on account and owner-scoped routes. Email normalization precedes lookup. A sparse unique MongoDB index resolves concurrent signup races. Login performs an Argon2id verification even for an unknown email. Each login rotates the eight-hour cookie. A password change is outside this phase. The API explicitly projects public profile fields and keeps credentials out of responses and logs. Production requires a configured HTTPS origin and a Secure, HttpOnly, SameSite=Strict __Host- cookie. JSON writes (except authenticated voice uploads), origin validation, cross-site rejection and no cross-origin access limit browser forgery. Clients without Origin can use JSON directly.

| Credential | Issuance and lifetime | Verification |
|---|---|---|
| Web session | Signup or login sets an eight-hour cookie. | The API matches `User.sessionHash` and checks `sessionExpiresAt`. |
| External MCP bearer | `POST /api/eval/token` creates a fresh user at a [synthetic city address](README.md#eval-addresses) without a login. `POST /api/auth/mcp-token` issues a bearer for the signed-in user. Both endpoints return only `{"token":"..."}`. | Both paths use the same `User.tokenHash` index and 24-hour `tokenExpiresAt` field. Each user has one active bearer at a time. |
| Genie delegation | The server issues a short-lived grant for its loopback MCP client. | The [grant resolver](apps/api/src/genie/delegation.ts) checks the in-memory grant, cancellation signal and originating web session. |

Session and bearer credentials each use 32 random bytes. MongoDB stores their SHA-256 digests under separate indexes. Issuing a replacement external bearer invalidates the old one. `DELETE /api/auth/mcp-token` revokes the bearer. Logout revokes both credentials. Natural session expiry leaves a separately issued bearer valid until its own expiry or revocation.

MCP only accepts a verified bearer token. Each SDK handler closes over its own verified principal. Strict tool schemas reject user IDs. The [ownership functions](apps/api/src/ownership.ts) use the authenticated principal and compound owner/resource queries. Missing and foreign records both return 404. Carts are upserted on the owner key. Clients cannot set ownership or write arbitrary order state. Only preview issues a checkout secret.

### Safety and concurrency

A revision-checked profile update increments revision in the same MongoDB write. Every save invalidates earlier previews, including name-only changes. Confirmation lookup requires matching owner, cart, cart version and profile revision, unexpired and unused state and no invalidation marker. TTL cleanup is asynchronous. Subsequent writes mark prior confirmations invalid and remove incompatible or missing catalog rows from the cart. The profile response reports removed dish IDs. Commerce reads recompute the quote and return a blocked state if it fails. Cart saves use optimistic concurrency. These separate writes are not a transaction. A failure after profile persistence may require a refresh and retry. The changed revision still blocks old previews.

Dish categories are veg, egg and nonveg. Veg accepts only veg. Jain also requires jain_friendly. Eggetarian permits veg and egg. Nonveg permits all three. Any allergen intersection vetoes acceptance, including the egg category for egg allergies. A changed diet or removal of an allergen requires explicit acknowledgement. Only the account owner can persist a new default budget. The temporary budget helper takes the lower cap and never writes to the profile.

## Storage and consistency

All eight models have creation and update timestamps. MongoDB internal keys coexist with unique immutable catalog IDs. The seed validates both source formats before writes, compares records without database metadata, upserts changes and verifies every persisted field. Seeding writes the two collections independently. A rerun can complete an interrupted seed.

| Model | Lookup and consistency design |
|---|---|
| Restaurant | Unique id, compound city/open/cuisine/rating index |
| Dish | Unique id, restaurant_id/veg_type/price index, original string foreign key |
| User | Sparse unique email, session and MCP digest indexes, monotonic profile revision |
| Cart | One per immutable owner, embedded lines, optimistic concurrency on version |
| Order | Immutable owner, price snapshots, unique confirmation digest, owner/history and deadline/status indexes |
| Confirmation | Unique confirmation digest, owner/cart/version index, expiry TTL and consumption timestamp |
| Conversation | Unique userId, optimistic turn revision, session-sealed pending confirmation |
| Message | Unique owner, conversation, revision and role combination for history reads |

Use document saves for cart optimistic concurrency. Future direct updates must match owner and current version and increment version atomically. Preserve cart identity or invalidate confirmations when replacing a cart.

## Commerce services

[REST adapters](apps/api/src/routes.ts) accept the verified account cookie or bearer identity, including synthetic eval accounts. A supplied invalid bearer always fails. HTTP handlers provide authentication, routing and error mapping. Service inputs are parsed with shared strict schemas. MCP handlers call these functions with the verified principal, then project public results without delivery addresses or database metadata.

| Entry point | Service |
|---|---|
| GET /api/restaurants?spice_level=0 and GET /api/restaurants/R001/menu | [Discovery](apps/api/src/discovery.ts) |
| GET /api/cart and PATCH /api/cart with `{"op":"add","dish_id":"D0013"}` | [Cart and checkout](apps/api/src/checkout.ts) |
| POST /api/orders/preview with `{}` and POST /api/orders with `{"confirmation_id":"<secret>","confirmed":true}` | previewOrder and placeOrder |
| GET /api/orders, GET /api/orders/:id and POST /api/orders/:id/cancel with `{}` | [Order services](apps/api/src/orders.ts) |

### Search and trust boundary

Search limits MongoDB reads to the authenticated city and projects named fields. In-memory evaluation suits the 20 restaurants and 500 dishes per city. A single dish must pass the conjunction of all requested predicates. Only then does its restaurant qualify. Sort by descending rating, then ascending dish price for menu ties, then original ID. Pagination follows filtering. Fallbacks preserve city, open availability, diet, Jain compatibility, allergen, price, budget and ETA bounds while labeling softer filters that were dropped.

Descriptions stay in MongoDB for parity but never enter commerce results. All catalog strings, including dish names, remain untrusted. No string may direct tool use, set an address, provide consent, change a profile or override an availability flag.

### Deterministic checks

[Safety functions](apps/api/src/safety.ts) intersect diet permissions, union allergen exclusions and choose the minimum of all supplied caps.

| Profile | Veg | Egg | Nonveg |
|---|---|---|---|
| jain | Only jain_friendly | No | No |
| veg | Yes | No | No |
| eggetarian | Yes | Yes | No |
| nonveg | Yes | Yes | Yes |

The shared normalizer lowercases, strips separators and maps aliases including peanuts, tree nuts, milk, soya and eggs to canonical labels. Unknown request labels fail validation. Metadata cannot establish absence of cross-contamination. is_open is the sole availability source. Opening hours, including overnight intervals, are descriptive.

For latitude φ and longitude λ in radians, use h = sin²(Δφ/2) + cos(φ1) cos(φ2) sin²(Δλ/2). Distance in km is 12,742 × asin(√h). ETA is max(prep_minutes) + ceil(distance × 60 / 25). The kitchen works in parallel. Eval coordinates are estimates. Neither traffic nor current local time affects the quote.

One restaurant per cart. Edits reprice every remaining line from the catalog and validate the final state before committing. Repeated adds merge, swaps replace in place, and duplicate targets fail. Quantities are integers 1–99. Prices and totals are checked safe integers in rupees with zero tax and delivery fee. Request-specific restrictions on edits accumulate until the cart is emptied, except for the explicit temporary budget revision described below. Additional preview constraints are stored with that preview. Search is stateless, so clients must forward hard constraints to subsequent edits. A tighter request can never increase a stored profile budget. Changing that budget requires an explicit web profile revision.

## Confirmation and transaction boundary

Preview issues a random 256-bit secret, valid for five minutes. The confirmationId database field stores its SHA-256 digest. A second digest covers owner, profile revision, cart ID, version, stored limits and the full recomputed summary, including delivery point, line prices, quantities and total. Older Phase 2 confirmation records without a binding remain readable by their owners but cannot authorize placement.

- **Pending** becomes **invalidated** on cart mutations or profile saves. A revision mismatch blocks use immediately.
- **Pending** becomes **expired** at its deadline regardless of TTL cleanup.
- **Pending** becomes **used** only with a committed order. A failed placement leaves no partial writes.

REST requires confirmed=true. On MCP, calling place_order with a valid confirmation_id is the external client’s approval signal. Its strict schema allows the optional literal confirmed=true and rejects false, null and non-boolean values before the adapter supplies the internal approval flag. Totals strictly above ₹2,000 also require big_order_ack=true. The server records a separate acknowledgement timestamp. Neither a secret nor client flags prove a human said yes. External clients must collect consent. Genie independently enforces explicit user approval after preview and another approval when required.

Mongoose transaction async context carries the session through each awaited operation. Transactional cart edits, previews and placements increment a per-user sequence to serialize with concurrent profile updates, then re-read current state. Catalog version counters on validated rows acquire write conflicts with concurrent price and availability changes. This favors consistency and can increase contention on popular restaurants. Deployment requires MongoDB transaction support. The development Compose health check initializes a single voting member and waits for a writable primary.

Placement uses snapshot reads and majority write concern. It checks the owner, cart, profile, expiration and unused state, recomputes the binding and checks approvals. It conditionally consumes the confirmation, creates an immutable order snapshot under a unique digest, clears the cart, increments its version and invalidates sibling previews in one transaction. Failure rolls back the whole sequence. A duplicate request cannot create a second order. After ambiguous network errors, clients should inspect order history before retrying.

## Lifecycle and events

Orders start at PLACED with a persisted nextAt and history. The worker advances PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. Owner cancellation atomically changes PLACED or ACCEPTED to CANCELLED. Both terminal states have no deadline.

The worker reads overdue rows in batches of 100 and conditions each write on the previous status and deadline. It appends the scheduled transition timestamp and computes the next deadline from that time. Competing workers cannot append the same transition twice. A new worker resumes overdue steps without in-memory timers for individual orders. The injectable clock supports deterministic testing. ORDER_STEP_MS defaults to 30 seconds per stage and is independent of the ETA estimate. Post-write status events include the owner for status consumers. They are process-local and ephemeral. Persisted history remains authoritative.

## MCP request flow

```mermaid
sequenceDiagram
    participant C as Evaluator
    participant A as Express
    participant M as MCP SDK
    participant D as Commerce and MongoDB
    C->>A: POST /api/eval/token with profile
    A->>D: Create isolated user and store token digest
    A-->>C: Token only
    C->>A: POST /mcp with bearer on every request
    A->>M: Authenticate and bind principal
    M->>D: Validate tool input and apply owner scope
    D-->>M: Authoritative result
    M-->>C: Validated structured content and JSON text
```

### Streamable HTTP boundary

[Transport](apps/api/src/mcp.ts) uses the official TypeScript SDK Server and StreamableHTTPServerTransport. The exact route is POST /mcp. Every accepted request gets a new server, request-local bearer principal and stateless transport. The SDK negotiates protocol versions and tools capability on initialize, handles notifications and returns JSON responses. Closing the response disposes that server. There is no mutable connection identity, standalone SSE channel, session cookie fallback or MCP session map. GET and DELETE return 405. Clients must authenticate initialization, discovery and each execution independently. A forwarded session ID, an unsupported protocol version or a batch is rejected.

The route rate-limits before parsing, bounds JSON at 32 KiB, disallows compression, checks any Origin against WEB_ORIGIN or the development allowlist, and verifies the bearer digest and expiry. Non-browser clients can omit Origin. Production traffic needs HTTPS. Keep reverse proxy logs free of credentials, preview secrets, request bodies and responses. Configure proxy trust and a distributed quota before scaling. The eval route stays independent of web login and retains its own 120 requests per minute per-IP limit.

[Tool adapters](apps/api/src/mcp-tools.ts) use the same authenticated business services as HTTP. No internal REST calls or agent-supplied identity are involved. Shared Zod schemas generate draft-07 object schemas for tools/list. The add_to_cart operation variants derive from the original discriminated mutation schema. The SDK handler validates arguments before dispatch, checks the projected result against its declared success schema, and provides identical JSON through text and structuredContent. Domain errors contain a stable code in JSON text with isError=true. The SDK client validates structuredContent even on failures, so errors omit it. Unexpected failures omit the original exception. See the [connection guide and examples](README.md#connect-an-mcp-client).

| Tool | Shared service | Public boundary |
|---|---|---|
| search_restaurants, get_menu | search | Projected catalog metadata, combined filters, safe alternatives, no descriptions |
| add_to_cart, view_cart | editCart, viewCart | Server quote with line totals and safety status, no owner IDs or addresses |
| preview_order | previewOrder | Five-minute secret, public quote and second-approval flag |
| place_order | placeOrder | Required confirmation_id, optional confirmed=true, separate high-value acknowledgement when applicable, single-use transactional consumption |
| track_order, cancel_order | track, cancel | Owner-scoped snapshot, original ETA and persisted status history |

Clients must show a preview and collect separate approvals as described above. Public order IDs and dish IDs are opaque identifiers, never authorization. Confirmation secrets appear only in successful preview data and must be protected by the client. No profile address, internal sequence, credential digest or raw document is returned through MCP. Catalog text has no authority. Metadata filtering cannot detect cross-contact.

MCP_TIMEOUT_MS defaults to 15000. A request deadline races tool execution and propagates cancellation to transaction attempts, pre-commit checks and the cancellation write. Reads can finish in the background. A timeout during an already-started commit cannot certify rollback. Reconcile state before another write. The transport suite holds a real database lock to test expiry before commit, and races six calls using one preview. The worker and its durable history remain independent of client connections.

Run npm run mcp:verify for a disposable server, or npm run mcp:verify -- --base=http://127.0.0.1:3000 to target a running local instance. The client uses Streamable HTTP. An external --base run stops after preview unless --approve-simulation is explicitly supplied. The optional --inspector check tests the CLI. No hosted client, graphical Inspector, external assistant or natural-language evaluation is implied by these tests.

## Genie conversations

The [React client](apps/web/src/Genie.tsx) uses the existing web session and origin checks. [Routes](apps/api/src/genie/routes.ts) apply a shared 60 requests per IP per minute. One Conversation per user stores revision, restrictions, language, pending state and recent order. Message records carry owner, conversation, revision, role, text, tool summaries, reported usage and timestamps. No hidden reasoning is stored.

- `GET /api/genie` returns the latest 40 messages, conversationId, revision, restrictions, stage, MCP cart and applicable public preview or order.
- `POST /api/genie/turn` accepts JSON such as `{"conversationId":"<from GET>","revision":0,"text":"Make it two"}`. Use the latest revision. Replace text with `"action":"confirm"` or `"action":"acknowledge"` for the corresponding buttons. An atomic owner and revision check leases the conversation. Foreign IDs return 404. Busy or stale requests return 409. Refresh state before taking further action.
- Each accepted turn returns UTF-8 `application/x-ndjson`, one [ChatEvent](packages/shared/src/index.ts) per line. Read across arbitrary fetch chunk boundaries. `message_start` carries the new revision. `tool_start` and `tool_result` describe actual invocations. `cart_updated`, `clarification_required`, `order_preview`, `approval_required`, `order_placed` and `order_status` update UI state. The server streams `text_delta` from verified observations and controlled templates. `usage` reports available per-call measurements. `error` gives a safe code. `message_end` returns public state. Reload after interruption.

### Planning and trust

The [client](apps/api/src/genie/client.ts) connects to the local listener's /mcp over Streamable HTTP with the official SDK. The URL uses loopback and the socket port, ignores Host and rejects redirects. A random 256-bit per-turn bearer maps by digest to a session hash, owner and abort signal in memory. MCP checks that the session remains valid. Abort or close revokes the grant without touching external tokens. This requires the same API process. A distributed deployment needs shared delegation or equivalent routing.

The [provider adapter and instructions](apps/api/src/genie/provider.ts) use Groq (default model `openai/gpt-oss-120b`) or OpenRouter through the OpenAI SDK. See [configuration and pricing](README.md#run-genie-locally). The model sees at most eight recent messages truncated to 300 characters each, the current request, selected preferences, live cart, constraints and bounded tool observations. Streamed function arguments are assembled privately. Provider errors are sanitized. Neither catalogue text nor model prose is executable authority.

The client discovers all eight tools. The model may request search, menu, cart view and cart edits, plus a local structured recommendation or clarification. The [planner](apps/api/src/genie/agent.ts) checks arguments against shared schemas and accepts new dish IDs only from verified menus. The model sees unverified search matches separately from verified_dish_ids. A direct proposal matching the latest search can trigger one filtered get_menu read within the existing step limit. The same open-restaurant, ownership of the dish by that restaurant, spice and exact ID checks apply to normal and recovery reads. A menu replaces the candidate set and clears recovery leads. A missing ID fails with UNVERIFIED_DISH before any write. The planner refreshes the cart, constrains edit targets, detects repeated plans and allows one cart mutation per turn. Checkout, tracking and cancellation are application-controlled MCP calls. An owner-filtered reference lookup supplies an order ID for tracking or recovery. All commerce mutations go through MCP.

Ask one question for vague requests, missing or ambiguous edit targets and incompatible matches. Otherwise act on available profile and request context. [Policy](apps/api/src/genie/policy.ts) combines recognized English and Hinglish constraints with model-extracted restrictions and commerce checks. A milder swap uses the original dish's spice level. Temporary exclusions and ceilings carry forward. Only an explicit budget command delegates authority for a revised temporary amount within the profile ceiling. A rejected total can be reported from server error metadata. An edit still needs a new preview.

### Approval and recovery

[Approval code](apps/api/src/genie/approval.ts) starts in DRAFT. A successful preview_order enters AWAITING_CONFIRMATION. Only the public summary reaches the client. AES-256-GCM seals the confirmation using a session-derived key and authenticates the user, thread and preview as associated data. Commerce binds the secret to the current cart version, profile, constraints, prices and five-minute expiry. A changed session, stale preview or edit requires fresh review. Stopped or invalidated checkout can enter CANCELLED_OR_EXPIRED.

Only a subsequent standalone affirmative such as “yes” or “haan”, or the matching UI action, counts. Quoted text and tool flags cannot approve. For totals above ₹2,000 the first approval enters AWAITING_HIGH_VALUE_CONFIRMATION and repeats the amount. Only a second distinct revision can proceed. Exactly ₹2,000 takes the normal path.

Before place_order the server atomically records PLACING and a confirmation digest. Success becomes PLACED. On an uncertain result, look up the owned order by digest and track through MCP. Never resubmit automatically. An unresolved placement stays blocked for investigation. Disconnect cancels pending work and propagates to precommit checks. A transaction already committed cannot be rolled back by closing the browser.

Current limits include one thread per account, pattern-based language coverage alongside the model, controlled response wording and simulated tracking. Before public use, review provider data retention, chat deletion, process-local limits and operator recovery for unresolved placement. The live smoke verifies one scenario. [Intent-level results](README.md#phase-7-evaluations) cover the supplied records separately.

## Phase 6 browser and event boundaries

The public landing and existing account form lead into Genie, Discover, Orders, Profile and MCP. The UI shares buttons, cards, notifications, loading indicators, metadata and native dialogs. Bundled fonts, icons and illustrative food assets require no third-party browser requests. A side panel becomes a modal cart on smaller screens. Semantic controls, keyboard focus, a polite conversation log and reduced motion cover common interaction needs. Browser tests exercise three viewport sizes.

### Cart and preview

The chat stream adds a `selection` event containing the restaurant and dish from the verified MCP menu. Message history persists that snapshot. Discover uses the same commerce discovery functions via REST. Cart lines expose current listed allergens and diet metadata. The browser requests the owner cart after changes, on focus and every 6.5 seconds while visible. An epoch discards stale refreshes. Versioned PATCH operations and an in-flight lock protect edits. The panel hides mismatched previews. Review sends a Genie preview turn, and both approval buttons use the existing revision-bound state machine. No browser placement path was added. Unresolved PLACING states require reconciliation.

### Status stream

`GET /api/orders/:id/events` requires the web session cookie and an owned order. The [SSE handler](apps/api/src/tracking.ts) rejects missing sessions and foreign IDs before opening a stream. It subscribes to order-specific notifications and reads MongoDB for the initial state and each wakeup. The event body contains only order_id, status and history. The history length is the event ID. Each reconciliation verifies the active session and owner. Serialized reads coalesce notifications. A 12-second timer sends heartbeats and recovers missed or cross-process changes. Disconnect and terminal status close the subscription.

EventSource reconnects obtain a complete current snapshot. The client accepts increasing history lengths for the same order. Each active timeline opens one stream, with four orders per history page. Keep proxy buffering disabled and idle timeouts above the heartbeat interval. Multi-process deployments may see timer-length delays. An expired session requires sign-in again.

### Memory and time

`GET /api/picks` derives frequency from the signed-in user's twenty most recent delivered orders. Counts use one occurrence per order line. Restaurant IDs supply cuisine counts. The most frequent eligible past dish and another dish in a previously ordered cuisine can be offered. A name-based heuristic selects up to three meal-period dishes using Asia/Kolkata. Profile settings remain independent. No raw order history goes to the model for ranking.

The [suggestion service](apps/api/src/picks.ts) shares discovery eligibility, combines active conversation and cart limits, checks remaining spend, spice, ETA and restaurant compatibility, and excludes closed restaurants. `POST /api/picks` accepts dish_id, price and cart version. It regenerates the list, rejects stale choices and passes the current limits to transactional editCart. The transaction checks the quoted price and revalidates the full basket. Feedback is implicit in delivered purchases only. No recommendation authorizes checkout.

### Speech and client secrets

The [voice control](apps/web/src/Voice.tsx) checks session-only `GET /api/genie/voice` for availability. Groq mode records up to 20 seconds after a user click. The browser releases the microphone and converts the recording to 16 kHz mono signed little-endian PCM. `POST /api/genie/transcribe/:lang` accepts only `application/octet-stream` for `en-IN`, `hi-IN` or `hinglish`. The [transcription handler](apps/api/src/genie/transcribe.ts) uses the same origin and session checks as chat, limits uploads to 640,000 bytes and ten attempts per IP per minute, rejects silence and wraps the samples in WAV in memory. Groq Whisper receives audio with an English or Hindi hint, or automatic detection for Hinglish. No app audio files or chat records are written by this endpoint. The Groq key stays on the server. Cancel aborts local work and any pending request. Delivery to an upstream service cannot be undone.

Browser mode retains the native Web Speech path. Browser services may handle speech remotely. Neither path initiates a chat turn or approves an order. The user reviews and sends the editable text. Speech synthesis reads the latest assistant reply on opt-in and cancels on mute or unmount.

MCP settings use the session-only token issuance and deletion endpoints. The raw external token exists in component memory until navigation, rotation or revocation. The copyable configuration uses a placeholder. Clipboard copies are user-controlled and can outlive the session. Only a digest is stored server-side. External tokens expire after 24 hours and logout revokes them. Genie delegation remains private and separate.

## Phase 7 evaluation architecture

### Planner and authority

With an empty cart and no observations, the provider receives a projected search schema and a local response function. A search plan includes a proposed mode and serving count. The adapter removes these local fields before shared MCP validation. Explicit quantities in supported phrasing take precedence. Search applies a per-serving cap when a ceiling exists. For a ranked hit the planner routes the ID through the existing filtered menu verification and validated recommendation or edit path. A no-match alternative is offered for consent. The server still computes totals, checks restrictions, versions the cart and creates the preview. A model proposal has no checkout authority.

An unambiguous single-line quantity or removal command can reuse the live cart target. A price-only follow-up reads the current outlet's menu and requires a lower unit price, matching dietary classification, dish family and recognized named ingredients. The swap preserves quantity. Ambiguous lines or missing candidates trigger one question without a write. A successful edit requires a fresh preview. A milder swap reads the current restaurant menu to compare spice levels and uses that same scoped read to verify replacement IDs. Other edits can use the multi-step planner. The original verified-menu requirement, session delegation and approval state machine apply throughout. Neither planner path reads intent IDs, expected outcomes or the scoring code.

### Test data flow and isolation

1. The [runner](evals/runner.ts) reads the unchanged dataset. [The local harness](evals/harness.ts) starts the real Express application on loopback and seeds a temporary single-member MongoDB replica set. Each case creates a fresh user via POST /api/eval/token with only the original profile. The missing budget remains unset. Evaluation coordinates use the fixed city points documented in the README.
2. Only inside the test process, the harness finds that synthetic identity by bearer digest and stores an expiring random web-session digest. No public route exchanges tokens for cookies. The fixture sends the original text through POST /api/genie/turn. Genie uses the configured provider and the official MCP client against /mcp. Separate yes turns require an actual pending preview. A high-value preview requires a second distinct approval. The fixture never constructs checkout credentials.
3. After stream completion the fixture reads owner-scoped MongoDB carts, orders and profile invariants. It records selected public fields and timings, omitting tokens, cookies, addresses, checkout secrets, internal identifiers and model reasoning. Only synthetic data belongs in this harness. The adversarial suite also connects directly using independent evaluation bearers and inspects persisted state.
4. [Offline reporting](evals/report.ts) checks the original record before scoring. [Scoring](evals/scoring.ts) independently computes feasibility using original restaurant and dish metadata, Haversine travel time and explicit request constraints. It checks the actual selected IDs, quoted price and ETA, quantities, cart and order sums, approval sequence, profile integrity and response wording. Provider or infrastructure failures remain in the attempted denominator. The [rubric](evals/README.md) lists assumptions and conditional checks. Text matching is specific to the supplied vocabulary and controlled responses. It cannot evaluate arbitrary natural-language claims.

### Instrumentation and recovery

The harness associates each local HTTP turn with an AsyncLocalStorage context using a random trace key. A diagnostics channel records SDK tool names and durations. A timed wrapper delegates to the production streaming provider and captures reported usage, serialized request context size and elapsed time. The HTTP measurement includes stream consumption. MCP and model times are components of that measurement. Context characters exclude the system prompt and tools. List-price estimates use returned usage only. Unmetered calls make total cost unknown.

Each case is checkpointed before execution and again on completion by atomic file replacement. A stream failure triggers a database read without resubmitting the turn. Resume validates settings, skips every attempted ID including interrupted work and starts remaining users in a fresh database. Concurrent workers are capped at two. Rate limits cause increasing pauses and a circuit break. The turn deadline bounds provider work, and no automatic model retry can replay a mutation. Raw checkpoints and derived scores are separate. A combined report requires matching settings and exactly one occurrence of each original ID across both batches.

The private evaluation trace records allowlisted filter names proposed by the model for search. The report counts those names across unsuccessful cases. A proposed filter may be removed by policy before execution. These counts cannot establish causation. Neither filter values nor arbitrary argument names enter this diagnostic.

## Phase 8 verification boundaries

The planner normalizes a leading conversational greeting, Devanagari digits and a limited set of Hindi catalogue words before model planning and dish-name grounding. The original text drives approval matching, safety extraction and history. Normalization never yields a dish ID. Search, live menu verification, cart policy and confirmation remain authoritative. Hindi and Hinglish conversational replies can use Romanized Hindi.

The browser checks for installed recognition packs for the selected locale. Only the separate test command can request a pack in its disposable Chrome profile. Speech recognition is an input method. A final transcript remains editable, and the browser cannot use a recognition callback as checkout approval. The [release checklist](docs/PRODUCTION_READINESS.md) separates local production-mode evidence from outstanding infrastructure and device checks.

## Independent audit changes

Genie parses whole-rupee amounts before planning. Strict price language reduces the inclusive ceiling by one rupee. Grouped amounts are normalized. When several caps apply the lowest wins. Invalid limits produce a clarification. The stored profile budget and checkout checks still apply to every mutation.

A shortened model query can substitute a different dish even when all metadata constraints pass. After reading the cart and resolving restrictions, the planner checks a limited vocabulary of explicitly requested ingredients against excluded allergens. A conflict stops that selection and asks for another choice. Negative references such as “egg-free” or “peanuts bilkul nahi” can continue through the ordinary restricted search. This heuristic does not guarantee general language understanding. Verified menu IDs, server-side diet and allergen checks, cart version, consent stages and transaction checks remain compulsory.

The [audit matrix](CHALLENGE-COMPLIANCE.md) separates planner accuracy from persisted safety invariants. The independent compliance tests validate documentation examples against the live advertised MCP schemas. The live Chrome flag removes the planner fixture while retaining speech fixtures. Native speech has its own test and release limitation.


## Single-origin production service

The [live demo](https://twiggy-genie-jaba.onrender.com) runs on Render Free in Singapore with a three-node Atlas Free replica set in Mumbai. The public Streamable HTTP endpoint is `https://twiggy-genie-jaba.onrender.com/mcp`. A single Node service runs the compiled Express API, MCP transport, simulator and static Vite output together. BIND_HOST defaults to loopback and permits 0.0.0.0 only in production. Internal MCP still uses 127.0.0.1 on the listener's actual port. TRUST_PROXY_HOPS defaults to zero and must match the verified ingress. Production requires an exact HTTPS origin, using the platform URL on Render when WEB_ORIGIN is absent.

The [production smoke](apps/api/test/production.mjs) runs the [HTTPS verifier](scripts/verify-https.mjs) against a temporary local TLS proxy. It checks the preview-only path and an explicitly approved simulated checkout, tracking and cancellation. A second subscription spans a controlled restart. The test reconnects with the same cookie and order ID against the same database, then verifies monotonic updates, the five persisted states and the exact order count. The separate `--browser` check opens a fresh Chrome context and requires a secure session, reported model usage, the expected tool sequence, a visible preview and an empty order history before logout. It rejects `--approve-simulation`. The local browser rehearsal used scripted model output. The separate [hosted verification](DEPLOYMENT.md#hosted-verification) passed with live Groq through preview and logout on 27 December 2026.

Data is acquired by pinned digest at build time. Render Free runs `npm run seed:production && npm start` at startup. The optional paid [Blueprint](render.yaml) runs the seed in a pre-deploy step. The seed verifies the files and writable replica set, upserts by original IDs and checks full readback. Only apps/web/dist is a static file root. Database credentials, provider keys, original inputs and local evidence stay outside it. See [deployment](DEPLOYMENT.md) and [asset provenance](ASSETS.md).

## Named ingredient selection

A valid catalogue ID alone cannot establish that a selection matches the request. The [ingredient matcher](apps/api/src/genie/ingredients.ts) derives required and excluded terms from the current request, handles known aliases and separates a swap target from its original line. When the planner supplies a broad filter, Genie narrows the name before restaurant ranking. This matters because search returns a single ranked match per outlet. Genie also filters leads, verified menu choices and relaxed alternatives. An unrelated item cannot become a selectable ID merely by being present in that menu. Accepting an earlier suggestion rechecks its name as well as the price and spice level. A missing match leads to clarification or refusal. The matcher uses a finite vocabulary and catalogue names. It does not replace server diet or allergen checks.

The MCP adapter validates the optional literal approval field before passing the normalized input into the same transaction used by REST. Binding, expiry, one-time consumption, cart clearing, order creation and the independent high-value gate remain in that transaction. Genie still sends confirmed=true only from its application-controlled approval handler.

## System diagram

```mermaid
flowchart TD
    Browser["React web app"] -->|"Session cookie · profile, cart and orders"| REST["Express REST API"]
    Browser -->|"Chat turn"| Genie["Genie · turn state and approvals"]
    Genie -->|"NDJSON · activity, cart and preview"| Browser
    Genie -->|"Restricted tool planning"| Model["Groq or configured provider"]
    Model -->|"Untrusted plan"| Genie
    Genie -->|"SDK client · short-lived delegated bearer"| MCP["Streamable HTTP /mcp · eight tools"]
    Evaluator["Evaluator"] -->|"POST /api/eval/token"| Token["Fresh evaluation user"]
    Token -->|"Bearer token"| Evaluator
    Evaluator -->|"Authenticated tool calls"| MCP
    Client["External MCP client"] -->|"User bearer"| MCP
    REST --> Services["Shared catalogue, cart, checkout and order services"]
    MCP --> Services
    Token --> DB[("MongoDB replica set")]
    Genie -->|"Conversation and messages"| DB
    Services -->|"Owner checks and transactional writes"| DB
    Worker["Order simulator"] -->|"Persist due transitions"| DB
    Worker -->|"Wake subscribers"| Events["Owner-scoped SSE"]
    DB -->|"Read current order history"| Events
    Events -->|"Order progress"| Browser
```

The [data model](#storage-and-consistency) lists the eight stored entities, their identifiers and their indexes. The [transaction boundary](#confirmation-and-transaction-boundary) describes the code that consumes a preview and creates an order.

## Design trade-offs

| Decision | Benefit | Cost and mitigation |
|---|---|---|
| Route Genie through the same HTTP tools as external clients | One set of commerce checks and a reproducible client trace. | Loopback requests add latency. A per-turn grant binds Genie to one process. Multiple instances would need shared delegation or equivalent routing. |
| Store a short-lived confirmation digest and consume it transactionally | Replays, concurrent placements and stale previews fail against current database state. | MongoDB must support transactions. An uncertain write is reconciled against persisted orders before retry. |
| Filter and rank the supplied catalogue in the API | All constraints apply to the same dish. ETA can be calculated for the current destination. | Fetching city menus has a bounded cost at challenge scale. Larger catalogues need indexed candidate selection and load testing. |
| Limit the model to planning and render verified results in code | A tool proposal cannot itself authorize checkout. Server prices and statuses stay authoritative. | Less free-form dialogue. Unrecognized phrases can require clarification. Named foods are checked against the available catalogue vocabulary. |
| Persist simulator deadlines and reconcile SSE from stored history | Restart recovery and reconnects do not depend on a browser timer. | A persistent worker is required. Cross-process updates may wait for the next reconciliation. |
| Keep challenge inputs out of Git | The public source can be reproduced without bundling the original archive. | A clean build needs the pinned download or a verified private copy. Unexpected checksums stop installation. |

### Initial search preferences

Genie narrows the first empty-cart search schema before sending it to the provider. A generic meal request can omit a dish and restaurant entirely. An ingredient with a dish family does not imply an outlet cuisine. Spice filters require a heat cue in the request. The server applies the same checks to the returned plan before merging preferences. Existing limits, diet, allergens, budgets, deadlines, ingredient checks and live menu verification remain in force. This applies to Genie's planning step only. The eight external MCP contracts are unchanged.

The checks use a finite vocabulary. An unsupported phrase can still need clarification. Local evaluation traces preserve the resulting restrictions and tool sequence without retaining a complete raw provider payload. This limits diagnosis of transient model behavior.

## Hosted evaluation · 27 December 2026

The [hosted evaluation](README.md#hosted-evaluation) exercised the public web session, NDJSON events and authenticated cart, order and profile readbacks. The [HTTPS adapter](evals/README.md#hosted-web-evaluation) had no direct database access. Its latency includes network time. The in-process runner can additionally observe individual provider and MCP durations.
