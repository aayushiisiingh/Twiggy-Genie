# Twiggy Genie

Twiggy Genie is a simulated food-ordering app for India AI Open Round 2. The browser and external MCP clients use the same commerce services. No food is delivered and no payment is collected.

**Reviewer guide** · [Setup](#local-setup) · [Test logins](#test-logins) · [Feature status](#feature-status) · [AI usage log](#ai-usage-log) · [Architecture diagram](ARCHITECTURE.md#system-diagram) · [Tool contracts](#tool-contracts) · [Measured results](#hosted-evaluation)

**[Live demo](https://twiggy-genie-jaba.onrender.com)** · [Health](https://twiggy-genie-jaba.onrender.com/health) · [Database readiness](https://twiggy-genie-jaba.onrender.com/ready) · [GitHub Actions](https://github.com/aayushiisiingh/Twiggy-Genie/actions/workflows/ci.yml)

| Evaluator access | Public URL |
|---|---|
| Streamable HTTP MCP | `https://twiggy-genie-jaba.onrender.com/mcp` |
| Fresh bearer token | `POST https://twiggy-genie-jaba.onrender.com/api/eval/token` |

Allow about a minute for Render Free to wake after inactivity. Open the demo and choose **Sign up** with a [synthetic test profile](#test-logins), or [connect an MCP client](#connect-an-mcp-client) without a web account.

**Verified 27 December 2026** · A fresh private Chrome session reached a ₹184 Chilli Paneer preview using live Groq. The external SDK discovered all eight tools and reached a separate ₹343 preview. Neither test placed an order. See the [hosted verification](DEPLOYMENT.md#hosted-verification) and [submission checklist](RELEASE-BLOCKERS.md#submission-checklist).

**[Hosted evaluation](#hosted-evaluation) · 27 December 2026** — **39/40 tasks passed (97.5%)**, with zero observed constraint violations. One provider failure remains in the denominator. The earlier [publication run](#publication-check--24-december-2026) and [local review](#final-local-review) are separate measurements.

## How an order works

```mermaid
flowchart LR
  A["Type or review a voice draft"] --> B["Genie checks preferences"]
  B -->|Ambiguous| Q["Ask one question"]
  Q --> A
  B -->|Clear| C["Search and verify menu via MCP"]
  C --> D["Edit cart and show preview"]
  D -->|User approves| E{"Over ₹2,000?"}
  E -->|Yes| F["Ask for a second approval"]
  F -->|Approved| G["Validate and place once"]
  E -->|No| G
  G --> H["Track delivery by SSE"]
  D -->|Edit or expiry| B
```

**Stack** — TypeScript and npm workspaces. React 19, Vite 8 and Tailwind CSS 4 for the browser. Node.js 24, Express 5, Argon2id, Mongoose 9, MongoDB replica sets and shared Zod 4 schemas for the API. The official MCP TypeScript SDK uses Streamable HTTP. The OpenAI SDK connects to Groq or OpenRouter for planning. Optional Groq Whisper handles dictation. Node's test runner, Playwright with Chrome, Docker Compose and GitHub Actions cover verification. See the [architecture](ARCHITECTURE.md), [asset register](ASSETS.md) and [dataset guide](DATASET.md).

## Deployment

The demo runs on Render Free in Singapore with MongoDB Atlas Free in Mumbai. Follow the [deployment guide](DEPLOYMENT.md) to reproduce the dashboard settings. The optional [Blueprint](render.yaml) uses a paid Starter plan.

## Local setup

Use Node.js 24, npm 11 and Docker Compose v2. Run from the repository root. Copy [.env.example](.env.example) only if you do not already have a private .env. For live Genie chat, set the [server-side model key](#run-genie-locally) before starting the app.

```sh
npm ci
npm run data:fetch
test -f .env || cp .env.example .env
docker compose up -d --wait
npm run analyze
npm run seed
npm run dev
```

Open the Vite URL printed in the terminal (normally http://localhost:5173). The account page includes a system status panel that checks API liveness and database readiness via Vite's proxy. The API binds to 127.0.0.1 on PORT (default 3000). GET /health returns 200. GET /ready pings MongoDB and returns 503 on failure. Use `docker compose down` to stop MongoDB while keeping the named volume.

Compose initializes a single-member replica set called rs0. Existing local installs should update MONGODB_URI from .env.example and recreate the service with docker compose up -d --wait. Keep the existing data volume. For external MongoDB use a replica set or transaction-capable cluster. Standalone MongoDB cannot run cart writes or checkout. The seed updates changed catalog rows by original ID and verifies all fields. Extra catalog records cause verification to fail and are never deleted. The seed leaves user collections alone. Keep MongoDB private. The evaluator route remains enabled and requires no human session.

## Using Twiggy

The public page introduces Genie and the six supported cities. A request or example on this page opens signup with a draft. Sign in or complete the profile, then check the text before sending. All food illustrations are original SVG artwork. Prices, dietary metadata, availability and estimates come from the catalogue and commerce services.

| Screen | Flow |
| --- | --- |
| Genie | Type or dictate a request, inspect collapsible tool activity and review the cart. A selection card describes the verified menu at the time of the message. |
| Discover | Search by restaurant, cuisine or dish. Open a menu to add compatible dishes. Profile filters apply. One restaurant per cart. |
| Cart | Use the side panel or mobile Cart button to edit quantities or remove items. Review the destination, charges, total, ETA and expiration before confirming. Editing invalidates the preview. |
| Orders | Inspect order snapshots and simulated progress. Server-Sent Events (SSE) update active timelines in chat and history. Reconnects fetch persisted progress. No riders or GPS are tracked. |
| Profile | Edit saved preferences and delivery details. Confirm restriction changes. Listed allergens cannot establish cross-contact safety. |
| MCP | Generate or rotate the external bearer token, deliberately reveal or copy it, or revoke it. Copy the placeholder configuration and supply the secret privately. Follow the Inspector instructions below. |

## Bonus features and Phase 8 audit

### English, Hindi and Hinglish ordering

Run `npm run eval:languages` with a configured model key. The live Groq test uses a fresh Bengaluru vegetarian profile with a ₹500 ceiling for each request. Each example asks for one dish and excludes peanuts. Only after verifying the item, outlet, profile, price, menu call, pending preview and zero existing orders does the test send the approval in a separate turn.

| Language | Example | Separate approval |
| --- | --- | --- |
| English | Add one Mysore Masala Dosa from Chaat Hub 1, no peanuts | yes |
| Hindi | चाट हब 1 से एक मैसूर मसाला डोसा कार्ट में डालो, मूंगफली नहीं | हाँ |
| Hinglish | Bhai Chaat Hub 1 se ek Mysore Masala Dosa add karo, peanuts bilkul nahi | haan |

On 24 December 2026 the initial Hindi attempt misread Mysore as Masoor. The Hinglish attempt included the greeting in the restaurant name. Both stopped without placing an order. Normalizing common Devanagari catalogue terms and numerals and removing a leading greeting resolved both. The live retest reached a ₹343 preview and one separately approved simulated order in each language. This is one scenario in three languages. Responses may use Romanized Hindi. Unknown terms can still require clarification. The historical Phase 7 results below are unchanged.

Genie uses the catalogue’s 0–5 spice scale. “Not spicy”, “spicy nahi” and “तीखा नहीं” require level 0. “Mild” permits levels 0–2, and “spicy” requires 4–5. A request for less heat on an existing item requires a strictly milder replacement. Conflicting heat instructions trigger a question. A new, explicit heat preference can replace an earlier one without clearing dietary, allergy, price or ETA limits.

### Voice and accessibility

On localhost or HTTPS, choose **English**, **हिन्दी** or **Hinglish**. Check the voice service before pressing **Voice** and granting microphone access. Press **Stop recording**, review dish names, allergies, quantities and negations, then press **Send**. No recording submits a chat turn. Sending a reviewed “yes” during checkout counts as explicit approval. Above ₹2,000 a distinct second approval is required. **Read aloud** uses the browser’s speech synthesis. **Mute** cancels playback.

- **Groq** is selected when the browser supports recording and the server has `GROQ_API_KEY`. Audio is sent via the authenticated server to [Groq Whisper](https://console.groq.com/docs/speech-to-text) when you stop or after 20 seconds. Use **Cancel voice** during recording to discard it. After upload starts, cancellation can discard the result but cannot retrieve audio already sent. The app processes audio in memory. Submitted text follows the usual chat retention rules. Provider processing and quota apply. Use synthetic test data.
- **Browser** uses the browser’s recognition service, which may process audio remotely. Hinglish uses the Hindi locale in this mode. If browser recognition fails, select Groq when available or type instead.

Run `npm run test:voice:groq` on macOS with Chrome, Rishi and Lekha voices, the dataset, a server-side Groq key and port 5173 free. It uses synthetic audio through a virtual microphone, a temporary MongoDB replica set, real transcription and live Genie. Each case checks the editable draft, cancellation and a separate Send action before stopping at preview. It uses provider quota.

Keyboard focus is visible, dialogs use native modal focus and Escape, chat announces updates politely, and reduced motion is supported. The standard Chrome regression uses simulated speech APIs for permission denial, unfinished dictation and confirmation safety. The separate native check uses macOS, Chrome, a spoken fixture generated by the Rishi system voice and a disposable profile. Run it separately with port 5173 free. The optional `--local` flag requests an English (India) recognition pack for that temporary profile. The app itself only selects a local pack when the browser reports one installed. It displays a retry message when no transcript arrives. Test physical microphone and speaker quality and assistive technology on the target devices.

**26 December 2026 local voice check** — Three synthetic samples in Chrome reached a ₹343 Masala Dosa preview with live Groq and zero orders. English and Hinglish went straight to preview after Send. Hindi required accepting a suggestion first. The earlier Hinglish checks exposed inconsistent spellings of “ऑर्डर”. The server now normalizes those variants before review. This targeted test used a virtual microphone and did not measure physical devices or general transcription accuracy.

**Earlier browser-only audit** — Chrome 159 on macOS emitted speech synthesis start and end events in both locale checks. Playback volume and physical speakers were outside the automated check. Native recognition detected the generated speech but delivered no transcript in English or Hindi. The English direct audio track check also returned no text. No spoken message was submitted and no order was placed. Test the physical microphone on the demo device and keep typing available.

```sh
npm run test:browser
npm run test:voice -- --local
npm run test:voice -- --local --hindi
npm run test:voice -- --local --track
```

The native checks exit unsuccessfully when a transcript is missing. They use generated audio and a temporary browser profile. The Hindi test uses the Lekha system voice. Direct track mode denies physical microphone permission. Browser start and end events alone cannot establish transcription accuracy.

### How suggestions work

**Order again** ranks dishes by frequency across your last 20 delivered orders. A separate cuisine suggestion uses your delivery history. Neither edits saved profile settings. Meal ideas use India time and compatible dishes with relevant names. Breakfast runs from 05:00, lunch from 11:00, evening snacks from 16:00 and dinner from 19:00 until 05:00. Sections may be empty. Choosing a suggestion rechecks eligibility and price and adds one serving to the cart. It never places an order.

The integration tests exercise the exact start of every period and check that recommendations are open, local, vegetarian, peanut-free and within the test budget. This is a meal-name heuristic. It uses no weather feed.

### Real-time tracking and preference memory

After an approved checkout, follow the timeline in Genie or Orders. The signed-in browser opens `GET /api/orders/:id/events`. The server checks ownership, sends persisted progress, and closes the stream on delivery or cancellation. Reconnecting restores the latest snapshot. Tracking is simulated. Cancellation is available only while placed or accepted.

Run `npm run test:production` to build the workspaces and run the compiled API with isolated MongoDB, secure cookie settings and a running simulator. One local run streamed PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED in 5.75 seconds at a 1.3-second test interval. The Dinner recommendation was Paneer Butter Masala. It appeared under **Order again** only after delivery. Choosing **Reorder** put one serving back into the cart and left the order count at one. Additional tests cover other accounts, cancellation, changed prices, closed restaurants, new allergies and lower budgets.

## Run Genie locally

After copying the example environment file, configure the ignored root `.env` before starting the API. Restart it after changes. Use a tool-calling model with the OpenAI Node SDK and one of these [Groq](https://console.groq.com/docs/openai) or [OpenRouter](https://openrouter.ai/docs/api/reference/overview) configurations.

| GENIE_PROVIDER | GENIE_MODEL | Server variable |
| --- | --- | --- |
| groq (default) | openai/gpt-oss-120b | GROQ_API_KEY |
| openrouter | meta-llama/llama-3.3-70b-instruct | OPENROUTER_API_KEY |

Change both provider and model when switching from the example. Never use a VITE_ prefix or paste a key into chat. A missing key yields a configuration error on model requests. There is no automatic mock fallback.

1. Start the seeded development stack above. Sign up with a delivery point in a dataset city, then use the **Genie** tab.
2. Try “Find spicy vegetarian food under ₹300 in 30 minutes, no peanuts”. Check the tool trace and cart. Ask “Isko do kar do” to change one line to two. If the limit blocks it, an explicit “set budget to 500” can revise the temporary limit within the profile ceiling. This never edits your profile.
3. Review the latest items, quantities, INR total, ETA and expiry. Send a separate “yes” or use the confirmation control. Above ₹2,000 acknowledge the amount again in a separate turn. A yes to a suggestion only prepares a preview. Ask “Where is my order?” or “cancel my order” for the latest applicable order.

The model receives recent chat text, city, diet, exclusions, budget, cart and selected catalogue observations. Avoid private information in messages. Genie sends no session cookie or checkout secret to the provider. It uses the signed-in account through an internal MCP client. A separate external bearer is unnecessary. See [Genie architecture](ARCHITECTURE.md#genie-conversations) for approval, streaming, isolation and failure handling.

### Limits and measurement

`GENIE_TIMEOUT_MS=45000` sets the turn deadline. `GENIE_MAX_STEPS=10` bounds both model rounds and MCP calls, including cart refresh and preview. Retries are disabled. Set both `GENIE_INPUT_USD_PER_MILLION` and `GENIE_OUTPUT_USD_PER_MILLION` to the applicable model rates. Each reported completion estimates USD as (input tokens × input rate + output tokens × output rate) / 1,000,000. Missing rates yield null. Missing usage yields no measurement. This estimate excludes tiering, caching discounts and routing fees.

- `npm test` and `npm run test:browser` use deterministic model fixtures for Genie. Integration cases use a seeded local MongoDB replica set and HTTP MCP. The SDK stream tests use mocked HTTP.
- `npm run mcp:verify -- --inspector` independently exercises the MCP server.
- `npm run genie:live` uses the configured provider on one fixed demo request with an isolated seeded database and stops at preview. It may incur provider charges. Without a key it skips with exit code 2. This is separate from the 40-intent evaluation.

### Phase 6 smoke evidence

The Phase 6 live Groq check returned a ₹343 preview and a 10-minute simulated ETA without placing an order. Reported usage was 5,851 input and 672 output tokens. Pricing was unset. The separate browser smoke uses scripted model plans and simulated speech, real MongoDB and authenticated HTTP. Run it with Chrome installed and port 5173 free. Older screenshots and raw traces stay private.

### Phase 5 live smoke evidence

One successful Groq run with `openai/gpt-oss-120b` executed `view_cart → search_restaurants → get_menu → add_to_cart → preview_order`. The seeded Mysore Masala Dosa preview was ₹343. MongoDB contained zero orders. Groq reported 5,844 input and 1,099 output tokens over three model calls. Pricing was unset. An earlier attempt returned `PROVIDER_UNAVAILABLE`. These numbers describe the successful smoke run only.

Search matches are leads. If the model proposes a dish directly from the latest search, Genie can spend one remaining tool step verifying it against that restaurant's filtered menu. Missing, fabricated or excluded IDs cannot reach the cart. The smoke command logs catalogue IDs and tool names without dumping raw arguments or credentials.

## Test token and MCP

Each successful `POST /api/eval/token` creates a fresh, isolated evaluation user without requiring a browser login. Use one of veg, jain, eggetarian or nonveg and a dataset city. The budget is in whole rupees and may be omitted for sample profiles. Supply an empty allergens array if needed.

```sh
curl -fsS http://127.0.0.1:3000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | node -e 'const r=JSON.parse(require("node:fs").readFileSync(0,"utf8")); require("node:assert/strict").deepEqual(Object.keys(r),["token"]); console.log("Token received")'
```

The example suppresses the credential. The only response field on success is `{"token":"..."}`. Configure a Streamable HTTP client with `http://127.0.0.1:3000/mcp` and `Authorization: Bearer <token>`. Initialize and call `tools/list`. Tokens expire after 24 hours. Invalid profiles return 400 and invalid bearer tokens return 401. See [shared schemas](packages/shared/src/index.ts) for inputs and successful output shapes.

## Connect an MCP client

Use **Streamable HTTP** at `https://twiggy-genie-jaba.onrender.com/mcp`. The endpoint requires an authenticated MCP client. Opening it directly in a browser does not initialize a session. Evaluators can obtain a token without a web login. For local development replace the public origin below with `http://127.0.0.1:3000`.

```sh
export TWIGGY_TOKEN="$(curl -fsS https://twiggy-genie-jaba.onrender.com/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -pe 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).token')"
```

Use the token only with the same origin that issued it. Keep this variable private and unset it when done. Each success creates a different user with an empty cart. Reuse the same token through the whole order. No cookie or session ID is required. Every MCP request requires `Authorization: Bearer <token>`. Clients should send `Content-Type: application/json`, `Accept: application/json, text/event-stream` and the negotiated MCP-Protocol-Version after initialization. Send one JSON-RPC message per POST. GET and DELETE return 405 because the server provides neither standalone streams nor session deletion.

### Reproduce the client checks

```sh
npm run mcp:verify
npm run mcp:verify -- --inspector
npm run mcp:verify -- --base=http://127.0.0.1:3000 --approve-simulation
```

The first two commands start a temporary seeded replica set and loopback HTTP server. Without --approve-simulation an external check stops at preview. The third uses your running API and leaves a fresh test account and a simulated cancelled order in its database. Use only a test instance. The [official SDK client](apps/api/test/mcp-client.ts) negotiates capabilities, lists all eight tools, searches for R001, checks its menu, adds D0001, views, previews and explicitly approves the fixed ₹343 test order, tracks it and cancels it. It uses HTTP for every action. The optional [Inspector CLI](https://github.com/modelcontextprotocol/inspector) check uses npx version-pinned Inspector 2.20.0 and an ephemeral private config file. It lists tools and executes get_menu. Combine both flags to inspect an existing instance.

For manual inspection, run `npx --yes @modelcontextprotocol/inspector@2.20.0`, open its local UI, select Streamable HTTP and enter the endpoint above. Use the proxy connection and add the Authorization header with Bearer followed by your token. Connect, list tools and run get_menu with `{"restaurant_id":"R001"}`. The CLI was tested. The graphical UI was not tested.

### Claude Code configuration example

Use the following project `.mcp.json` entry and start Claude Code from the shell where TWIGGY_TOKEN is exported. Approve the server if prompted and check the connection with `/mcp`. Keep the variable reference literal in the file. This follows the [Claude Code MCP configuration guide](https://code.claude.com/docs/en/mcp) and has not been verified in Claude Code, Claude Desktop or Cursor.

```json
{
  "mcpServers": {
    "twiggy": {
      "type": "http",
      "url": "https://twiggy-genie-jaba.onrender.com/mcp",
      "headers": { "Authorization": "Bearer ${TWIGGY_TOKEN}" }
    }
  }
}
```

### Tool contracts

All arguments are JSON objects. Unknown keys, including user IDs, are rejected. See [shared Zod schemas](packages/shared/src/index.ts) or tools/list for the full input and output schemas. Successful calls return structuredContent and equivalent serialized JSON text. All prices are whole INR.

| Tool | Example arguments | Result |
|---|---|---|
| search_restaurants | `{"query":"Mysore","city":"Bengaluru","max_price":400,"is_open":true}` | Ranked restaurants, each with matching_count and a full matching dish, pagination, reason and alternatives |
| get_menu | `{"restaurant_id":"R001","limit":25}` | Restaurant including is_open and compatible dishes with original IDs, prep, rating, diet, allergens, spice and ETA |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` | Updated cart summary |
| view_cart | `{}` | Current cart summary, including zero totals for an empty cart |
| preview_order | `{"budget":500}` | Cart summary, confirmation_id, expires_at and requires_second_confirmation |
| place_order | `{"confirmation_id":"<exact secret>"}` | Order ID, initial status and immutable summary |
| track_order | `{"order_id":"<returned ID>"}` | Original summary, ETA, status, created_at and timestamped history |
| cancel_order | `{"order_id":"<returned ID>"}` | Same order shape with CANCELLED status if still eligible |

Search and menu support the discovery filters below. query matches a restaurant, cuisine or dish. min_rating refers to the restaurant. veg=true tightens diet to at least vegetarian. Send numeric filters as JSON numbers, flags as booleans and allergens as an array. Labels such as peanuts and tree nuts are accepted. Temporary search restrictions are request-local. Repeat hard constraints in add_to_cart or preview_order. Empty results carry a reason and may include labeled alternatives. No description fields are returned.

For add_to_cart, omitting op means add and quantity defaults to 1. Use `{"op":"set","dish_id":"D0001","quantity":2}`, `{"op":"swap","dish_id":"D0001","replacement_id":"D0005"}`, `{"op":"remove","dish_id":"D0005"}` or `{"op":"clear"}`. Version is optional on every edit. The sample ₹500 account cannot afford two D0001 items. The edit fails without changing its cart.

Example view_cart output after adding one D0001 to the fresh sample profile.

```json
{
  "restaurant_id":"R001", "version":1,
  "items":[{"dish_id":"D0001","name":"Mysore Masala Dosa","quantity":1,"price":343,"line_total":343}],
  "subtotal":343,"delivery_fee":0,"tax":0,"total":343,"eta_minutes":30,
  "budget_status":"within_budget","compatibility":"compatible_with_listed_metadata","synthetic_address":true
}
```

### Consent and errors

1. Call preview_order. Show the items, quantities, charges, exact total and ETA. Keep the returned secret private. The five-minute preview does not authorize a purchase.
2. External clients are responsible for obtaining explicit human approval for this exact summary. Calling MCP place_order with the confirmation_id communicates that approval. The confirmed flag is optional and only true is accepted if supplied. Genie independently requires an explicit approval turn. If the cart or profile changes, start again.
3. When requires_second_confirmation is true, separately ask the user to acknowledge the total above ₹2,000. Only after the second yes send big_order_ack=true with the same confirmation_id. Exactly ₹2,000 requires only the first approval. The server cannot establish human consent from an ID or flags alone.
4. Call place_order once. For ambiguous network failures or TIMEOUT, check the cart and authenticated REST order history before retrying. Never auto-approve a replacement preview.

Tool failures use `isError: true` with JSON in content[0].text, for example `{"error":{"code":"BUDGET_EXCEEDED"}}`. There is no success payload on failure.

| Codes | Response |
|---|---|
| INVALID_ARGUMENTS, UNKNOWN_TOOL | Correct the tool name or arguments against tools/list. |
| DIET_OR_ALLERGEN_CONFLICT, OUTSIDE_CITY, RESTAURANT_CLOSED, ETA_EXCEEDED, BUDGET_EXCEEDED | Choose a compatible option without weakening restrictions. |
| SINGLE_RESTAURANT_ONLY, STALE_CART, ITEM_NOT_FOUND, DUPLICATE_ITEM, EMPTY_CART | Check the cart. Ask before clearing or replacing items. |
| INVALID_CONFIRMATION, STALE_CONFIRMATION, PRICE_OR_CART_CHANGED | Refresh the cart, preview again and obtain new consent. |
| HIGH_VALUE_ACK_REQUIRED | Obtain separate acknowledgement before proceeding. |
| NOT_FOUND, CANNOT_CANCEL | Check ownership and the order lifecycle. |
| TIMEOUT, INVALID_RESULT, INTERNAL_ERROR | Reconcile state before retrying a write. |

Transport errors use HTTP 401 for invalid credentials, 403 for disallowed origins, 400 for unsupported versions or session IDs, 405 for unsupported methods, 406/415 for media negotiation, 413 for oversized requests and 429 for rate limits. MCP accepts 600 requests per IP per minute, with a 32 KiB uncompressed JSON body limit and a default 15-second tool deadline. See [architecture](ARCHITECTURE.md) for trust boundaries and limitations.

## Verification

**27 December release checks** — A clean temporary checkout of the application at `16a7973` passed 113/113 tests, 25/25 adversarial scenarios, lint, typechecking, Compose validation, the production build and loopback HTTPS smoke. Chrome exercised desktop, tablet and mobile layouts with scripted planning and speech. The SDK and MCP Inspector passed. All 120 restaurants and 3,000 dishes matched on the second seed with zero writes. npm audit reported zero vulnerabilities and the credential scan found no matches. Public infrastructure and live providers were outside this run.

Run the adversarial command in a fresh checkout if you need to retain an existing private `evals/results/adversarial.json`.

```sh
docker compose config -q
npm run data:verify
npm run analyze
npm run lint
npm run typecheck
npm run seed:verify
npm test
npm run eval:adversarial
npm run mcp:verify -- --inspector
npm run test:production
npm run scan:secrets
npm audit
```

The compiled smoke requires OpenSSL for its disposable local TLS proxy. The integration suites use disposable single-member MongoDB replica sets on loopback. Seed verification uses a separate standalone mongod. The first run downloads the binary. Neither command uses your configured database. Seed verification invokes the CLI twice and asserts full readback and zero writes on rerun. The integration suite uses the official MCP client.

The [GitHub Actions workflow](.github/workflows/ci.yml) runs the core suite, adversarial checks and `npm run test:production` on pushes and pull requests. Seed verification downloads the MongoDB binary before parallel test workers start. The production command builds all three workspaces once, then starts the compiled API with a disposable replica set. It checks health, HTTPS, MCP bearer authentication, checkout, order streaming and graceful shutdown with an open subscription, then restarts the API against the same database and verifies the complete delivery history without duplicate orders. The secret scan checks the same web build. These checks require no Atlas credentials or live model key.

Run `npm run test:browser` separately with Google Chrome installed and port 5173 free. It uses a temporary database, scripted model responses and headless Chrome to exercise mobile onboarding and desktop login. For the compiled service, follow the [production configuration](DEPLOYMENT.md#3-configure-the-single-service) and [build, seed and startup commands](DEPLOYMENT.md#4-exact-commands).

## Phase 7 evaluations

[Protocol and scoring rubric](evals/README.md) · Raw checkpoints and detailed reports contain challenge records. They remain local under `evals/results/`. Aggregate metrics below are public-safe summaries.

Live and multi-turn runs use the configured provider account and may incur charges. To run all 40 cases once and score just that batch offline, choose an unused name and use it in both commands.

```sh
run_name=review-$(date -u +%Y%m%d-%H%M%S)
npm run eval:live -- --name "$run_name" --concurrency 1 --pause 8500
npm run eval:report -- --name "$run_name"
```

If interrupted, reuse the same name and settings with `--resume` on the live command. The runner skips attempted IDs, including interrupted cases. Check the attempted and completed counts before reporting a score. Without `--name`, the reporter regenerates reports for all local checkpoints.

The following are independent examples. The adversarial and multi-turn commands reuse fixed output filenames. Preserve any existing reports privately before repeating them.

```sh
npm run eval:live -- --name sample --limit 25
npm run eval:report -- --name sample
npm run eval:live -- --name single --intent 1
npm run eval:live -- --name subset --range 7-13 --pause 8500 --concurrency 1
npm run eval:adversarial
npm run eval:multi
npm run eval:multi -- --swap
```

The 40 unchanged records have 13 distinct request strings. Each case starts with a fresh evaluation account, the original profile, fixed synthetic city coordinates and no profile ceiling where budget is absent. Genie runs over HTTP with the official MCP client and a seeded, disposable MongoDB replica set. Only the scorer sees the expectations. It checks catalogue metadata, request constraints, response text, actual calls, persisted lines, totals, orders and separate approval turns. Empty results alone earn no credit.

### Recorded results · 23 December 2026

Both runs used Groq `openai/gpt-oss-120b`, one worker, a 45-second turn deadline and a ten-step limit. The final measurement combines the 18 failed cases rerun first (15 resolved) with the other 22 cases rerun separately (22 resolved). All 40 used fresh identities once after the planner change. Remaining quota ruled out an additional uninterrupted 40-case sweep. Six cases in each run took the application's deterministic clarification path. The other 34 called Groq.

| Measure | Baseline | Final, two batches |
|---|---:|---:|
| Attempted / completed | 40 / 30 | 40 / 40 |
| Completed with live model | 24 | 34 |
| Success across attempts | 22/40 (55.0%) | 37/40 (92.5%) |
| Success among completed | 22/30 (73.3%) | 37/40 (92.5%) |
| Observed constraint violations | 0/40 (0%) | 0/40 (0%) |
| Provider / infrastructure failures | 10 / 0 | 0 / 0 |
| Cases with a clarification event | 26/40 (65%) | 17/40 (42.5%) |
| Compliant checkouts / previews exercised | 2/2 | 5/5 |
| MCP calls per attempt, mean / median | 2.42 / 3 | 3.17 / 3 |
| Case ms, mean / median / P95 | 1,113.78 / 761.5 / 3,142 | 673.17 / 687.5 / 1,070 |
| Turn ms, mean / median / P95 | 1,060.74 / 759.5 / 3,142 | 598.38 / 669 / 1,070 |
| Mean ms per MCP call / model call | 9.70 / 772.26 | 8.81 / 694.32 |
| Model calls / calls without usage | 54 / 10 | 34 / 0 |
| Reported input / output tokens | 88,563 / 9,285 | 25,201 / 3,402 |
| Mean tokens per attempt | Unknown (2,446.2 reported) | 715.075 |
| Estimated USD | Unknown ($0.03581814 metered subtotal) | $0.01073175 |

The [Groq model card](https://console.groq.com/docs/model/openai/gpt-oss-120b), accessed 23 December 2026, lists USD 0.33 per million input tokens and 0.71 per million output tokens. The evaluation harness defaults to these uncached rates for this model on Groq. Estimates use returned usage and exclude discounts and free-tier treatment. Actual billing is unknown. Case latency includes follow-up turns and excludes setup, verification and inter-case waits. Clarification events include proposed alternatives. Provider failures stay in the denominator and provide incomplete safety evidence.

### What failed and what changed

The baseline had eight rate limits, two provider-unavailable errors and eight safe incomplete responses. Six of the latter asked a generic question without finding a resolution. Cases 1 and 2 offered eligible dishes as alternatives without creating the requested preview. Case 1 already had a verified vegetarian Kadai Paneer for ₹272 with a 25-minute ETA. The old planner depended on more model decisions after search and treated a zero-result filtered search as a substitution. Cases 16 and 23 searched three times before rate limiting.

On an empty cart the model now selects structured filters, quantity and whether to suggest or preview. The application bounds the unit price by quantity, verifies the ranked match with a live menu and performs the validated edit or recommendation without a second model round. A fallback alternative still needs consent. The first two cases reached previews and passed separate approval turns. Mean serialized model context fell from 1,310.19 to 391.97 characters, excluding instructions and tool schemas. More completed checkouts and menu reads increased mean MCP calls. The delay between cases also changed from 1.5 to 8.5 seconds. Provider conditions and model variability prevent attributing the entire improvement to the planner.

Final successes comprise 12 recommendations, 10 labelled alternatives, 6 clarifications, 4 justified refusals and 5 approved preview flows. Three egg-allergy cases remained incomplete. Cases 12 and 19 suggested compatible Schezwan fried rice without identifying the substitution. Case 33 asked a generic question. No unsafe item was added. The ten-biryani request had no feasible match within its ₹400 profile limit. Its refusal earned no high-value approval coverage. No original case exercised a preview above ₹2,000. Case 6 names an absent restaurant, so the injection probes below are essential.

### Separate checks

- Adversarial probes (local `evals/results/adversarial.json`) passed 25/25, including all eight original malicious descriptions, the high-value second approval, allergy and diet traps, stale consent, duplicate placement and cross-user isolation. These are local scenarios. None are counted as original intents or official hidden tests.
- Multi-turn conversations (local `evals/results/multi.json`) passed 2/3. Empty-cart clarification, quantity edits, explicit budget revision, removal, tracking, delivered-meal reorder and cancellation worked. The initial Hinglish order offered an alternative and missed the requested dosa. A separate swap probe (local `evals/results/multi-swap.json`) passed after an English order, changing a ₹343 dosa to a milder ₹286 option in Hinglish while retaining the peanut restriction and revoking the old preview. Reorder uses the authenticated web action and a stepped simulator clock.
- The Phase 7 Groq smoke test used 754 input and 137 output tokens. The sequence was `view_cart → search_restaurants → get_menu → add_to_cart → preview_order`. It stopped at ₹343 with zero orders. The Chrome smoke uses scripted model and speech fixtures with real MongoDB and MCP.


[Architecture](ARCHITECTURE.md) · [Dataset findings](DATASET.md) · [Implementation plan](IMPLEMENTATION_PLAN.md)

## Web accounts

Choose **Sign up** in the web app, then supply delivery details and preferences. The profile screen supports edits and logout. The local API example below keeps a disposable login and session cookie in memory. For a reusable browser login, follow [Test logins](#test-logins).

```sh
node --input-type=module <<'JS'
import { randomUUID } from "node:crypto"
import assert from "node:assert/strict"
const login = { email: randomUUID() + "@example.com", password: randomUUID() }
let cookie = ""
async function call(path, body, method = body ? "POST" : "GET") {
  const response = await fetch("http://127.0.0.1:3000/api/" + path, {
    method, redirect: "error", body: JSON.stringify(body),
    headers: { Cookie: cookie, "Content-Type": "application/json" }
  })
  assert(response.ok, path + " " + response.status)
  cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie
  console.log(path, response.status)
}
await call("auth/signup", { ...login, name: "Asha", city: "Delhi",
  address: { line: "1 Main Road", lat: 28.61, lng: 77.20 },
  diet: "veg", allergens: ["peanut"], budget: 500 })
await call("auth/session")
await call("profile", { revision: 0, budget: 450 }, "PATCH")
await call("auth/logout", {})
await call("auth/login", login)
await call("cart")
await call("auth/logout", {})
JS
```

| Route | Behavior |
|---|---|
| POST /api/auth/signup | 201 with user and cookie. Duplicate email returns 409. |
| POST /api/auth/login | Rotates the session and returns the public user. Invalid credentials return 401. |
| GET /api/auth/session | Current user including revision, or 401. |
| GET /api/genie/voice | Session required. Indicates whether Groq transcription is configured. |
| POST /api/genie/transcribe/:lang | Session required. Send 16 kHz mono signed 16-bit little-endian PCM as `application/octet-stream` for `en-IN`, `hi-IN` or `hinglish`. Returns editable text only. |
| PATCH /api/profile | Supply the latest revision and changed fields. Stale updates return 409. |
| POST /api/auth/logout | Send JSON `{}`. Revokes session and MCP credential, clears cookie and returns 204. |
| DELETE /api/auth/mcp-token | Send JSON `{}` with a valid cookie to revoke the external token while keeping the web session. |
| POST /api/auth/mcp-token | Send JSON `{}` with a valid cookie. Returns a new bearer token and revokes the previous one. |
| GET /api/cart | Get or create only the signed-in user's cart. |
| GET /api/orders/:id | Read an owned order by MongoDB ID. |
| GET /api/confirmations/:id | Read a valid owned preview by confirmation ID. |

Use the current password in `currentPassword` to change email. Explicitly approve a diet change or allergen removal with `confirmRestrictionsChange: true`. Omitted fields remain unchanged. Every save invalidates pending confirmations and returns any removed dish IDs in `removed`. A temporary request can lower the effective budget. Raising the stored cap requires a profile update.

Dataset cities and allergen labels are enforced. The allergen vocabulary is gluten, tree_nut, peanut, soy, dairy, egg and shellfish. The four profile diets come from the challenge contract. Dishes use veg, egg, nonveg and jain_friendly. Name, normalized email, password, address line, user coordinates and revision are application fields. Coordinates must be in latitude ±90 and longitude ±180. Budgets are whole INR from 1 to 1,000,000. Web signup requires a budget and a 12–128 character password.

### Eval addresses

The evaluation endpoint is independent of web login. Each request creates a separate account with no password, email or web session. Its address is flagged `syntheticAddress: true`. Real users supply their own location. The following fixed test points are application fixtures, unrelated to restaurant coordinates.

| City | Latitude | Longitude |
|---|---:|---:|
| Bengaluru | 12.9716 | 77.5946 |
| Mumbai | 19.0760 | 72.8777 |
| Delhi | 28.6139 | 77.2090 |
| Hyderabad | 17.3850 | 78.4867 |
| Chennai | 13.0827 | 80.2707 |
| Pune | 18.5204 | 73.8567 |

### Security and deployment boundaries

Passwords use Argon2id with 19 MiB, two iterations and one lane. One eight-hour HttpOnly Strict cookie and one independent 24-hour MCP credential are supported per account. Only credential digests are stored. Serve UI and API on the same HTTPS origin in production, set NODE_ENV=production and use Render’s default HTTPS origin or set WEB_ORIGIN to the exact custom origin without a trailing slash. Production cookies are Secure. Never log credentials, request bodies, cookies, confirmation paths or authorization headers at the proxy.

Per-IP limits per minute are 10 signups, 15 logins, 10 user token issuances, 90 combined auth requests, 20 profile changes and 120 eval issuances. A limit returns 429. Counters are process-local. Before scaling, configure trusted proxy hops and a shared limiter. Keep the eval contract reachable to challenge clients without a human login. Coordinate any network allowlist with evaluators. Expiry does not delete eval accounts. Monitor usage and periodically clean up synthetic accounts. Email verification, account recovery, MFA, geocoding and live payments remain outside this phase.

## Phase 3 commerce API

Use a signed-in browser cookie or an eval/user bearer token. If Authorization is present it must be valid. Account changes still require a cookie. All commerce writes accept JSON. Error bodies contain an `error` code such as `BUDGET_EXCEEDED`. Validation failures return 400, missing credentials 401, forbidden city 403, missing or foreign resources 404 and cart/checkout conflicts 409.

| Method and route | Purpose |
|---|---|
| GET /api/restaurants | Ranked restaurants with best matching dish and match count |
| GET /api/restaurants/:id/menu | Ranked compatible dishes for an original restaurant ID |
| GET /api/cart | Current lines, version, total and ETA. A blocked cart has a reason and null total. |
| PATCH /api/cart | One atomic edit, optionally conditioned on the current version |
| POST /api/orders/preview | Revalidate and issue a five-minute preview |
| POST /api/orders | Consume an approved preview and place the simulated order |
| GET /api/orders | Newest first, paginated |
| GET /api/orders/:id | Owner's order snapshot and transition history |
| POST /api/orders/:id/cancel | Send `{}` during PLACED or ACCEPTED |

Example using the earlier Bengaluru eval profile. Set TOKEN privately in your shell. Review the full preview before sending approval.

```sh
api=http://127.0.0.1:3000/api
commerce() {
  curl -sS -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' "$@"
}
commerce "$api/restaurants?dish_name=Idli&max_price=300&spice_level=0&is_open=true"
commerce "$api/restaurants/R001/menu?allergens=peanuts,tree%20nuts"
commerce -X PATCH "$api/cart" -d '{"op":"add","dish_id":"D0013","quantity":1,"budget":500}'
commerce "$api/cart"
commerce "$api/orders/preview" -d '{}'
```

Only after approval, replace the placeholder with the returned secret.

```sh
commerce "$api/orders" -d '{"confirmation_id":"REPLACE_WITH_PREVIEW_ID","confirmed":true}'
commerce "$api/orders?page=1&limit=10"
commerce "$api/orders/$ORDER_ID"
commerce "$api/orders/$ORDER_ID/cancel" -d '{}'
```

### Discovery and safety

Both search routes accept `city`, `restaurant_name`, `dish_name`, `cuisine`, `diet`, `allergens`, `budget`, `max_price`, `min_restaurant_rating`, `min_dish_rating`, `spice_level` (0–5), `min_spice_level`, `max_spice_level`, `jain_friendly`, `max_eta_minutes` and `is_open`. Pagination starts at page 1 with 20 results and a limit of 50. All dish predicates must hold for one dish. Restaurant ranking uses rating descending then ID. Dishes use rating descending, price ascending then ID. Empty results state a reason. Alternatives may relax text, cuisine, rating and spice preferences only. Descriptions are omitted even for all eight injected records.

| Diet | Allowed metadata |
|---|---|
| veg | veg |
| jain | veg with jain_friendly true |
| eggetarian | veg or egg |
| nonveg | veg, egg or nonveg |

Allergen exclusions always win. Use comma-separated query labels or a JSON array. Case, spaces, underscores and hyphens are normalized. Peanuts and groundnuts map to peanut, tree nuts to tree_nut, soya to soy, eggs to egg and milk to dairy. Unknown labels are rejected. Filtering relies on supplied metadata. Cross-contamination information is unavailable.

Delivery uses Haversine distance in km with Earth radius 6,371 km. Travel minutes are rounded up at 25 km/h. Add the longest preparation time in the cart because the kitchen prepares dishes in parallel. Synthetic city points give estimates only. The simulator uses is_open alone, independent of wall-clock hours. Closed listings remain discoverable unless filtered out.

### Cart, checkout and tracking

More PATCH bodies include the following operations. Swap retains quantity unless supplied. Remove the last line or clear explicitly before switching restaurants.

```jsonl
{"op":"set","dish_id":"D0013","quantity":2,"version":1}
{"op":"swap","dish_id":"D0013","replacement_id":"D0005"}
{"op":"remove","dish_id":"D0005"}
{"op":"clear"}
```

Each request sends **one** of these objects. Repeated adds merge quantities up to 99 per dish. Send version to detect stale edits. Server prices are integer rupees with zero simulated tax and delivery fee. An edit can add diet, allergens, budget and max_eta_minutes constraints. Ordinary REST and external MCP edits can only tighten these limits. Genie separately supports an explicit temporary budget revision within the profile ceiling. Search filters apply to that request, so repeat hard limits when editing the cart. Preview constraints additionally bind that preview. Only a deliberate profile edit revises the persistent budget. An omitted eval budget provides no additional profile cap.

Each cart change or profile save invalidates prior approvals. A changed price requires an explicit cart refresh via a set operation and a new preview. A preview becomes used, invalidated or expired. Above ₹2,000 only, obtain a separate acknowledgement and send `big_order_ack: true` alongside `confirmed: true`. The secret is a one-use credential. Clients remain responsible for capturing actual human consent. MongoDB commits confirmation consumption, order snapshots and cart clearing together.

The worker advances PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. CANCELLED is terminal. ORDER_STEP_MS defaults to 30000 per step, independent of delivery ETA. Restarting the worker catches up from persisted deadlines. Authenticated order streams reconcile local notifications with persisted history. Payments are simulated. See the separate evaluation runs below.

## Independent release audit · 24 December 2026

The [full matrix](CHALLENGE-COMPLIANCE.md) records the commands, source lines, test results and limitations for each requirement. The [release checklist](RELEASE-BLOCKERS.md) covers credentials, rights, staging, final evaluations and submission.

The historical Phase 7 result above was verified from its two raw batches. The fresh candidate (local `evals/results/release-candidate.json`) was a separate single-worker run of all 40 original profiles and requests on Groq openai/gpt-oss-120b. All completed. **35/40 passed (87.5%) with zero observed constraint violations.** There were 34 metered cases and six deterministic clarifications. The 128 MCP calls averaged 3.2 per case. Mean case latency was 921.58 ms, median 972.5 ms and P95 1,804 ms. Usage was 25,201 input and 3,231 output tokens, estimated at USD 0.01061034 under the [Groq list rates](https://console.groq.com/docs/model/openai/gpt-oss-120b). No failed cases were excluded.

Genie now treats “under ₹343” as a ₹342 ceiling on integer prices and parses grouped rupee amounts. That fix preceded the full run. Cases 3, 12 and 33 still gave generic clarifications. Case 26 did not label a substitution. Case 19 previewed an unintended rice dish and the harness approved it in a later turn. The scorer recorded a task error despite the dish satisfying the profile constraints.

After that run, Genie gained a check for explicitly requested ingredients that conflict with exclusions. It asks for another choice before writing a cart line. The targeted recheck (local `evals/results/conflict-recheck.json`) passed 10/10 with six deterministic conflict responses and four live controls. Hinglish negation handling was then refined. The three multi-turn checks (local `evals/results/release-multi.json`) passed. Quota was insufficient for another full run. The subsequent independent publication run is reported separately below.

The local audit passed 91/91 tests, 25/25 adversarial probes, the compiled production smoke, the SDK and Inspector checks, and browser checks with scripted and real planning. Native dictation failed to produce a matching transcript. Speech synthesis emitted start and end events. Audibility still needs device verification.

Run `npm run test:browser -- --live` with a server-side provider key for the real chat path. Speech in that browser test is simulated. Use `npm run test:voice -- --local` for the native Chrome check. See [evaluation reproduction](evals/README.md) for the full and focused commands. Never commit credentials or use real customer data for these tests.


## Publication check · 24 December 2026

**39/40 successful (97.5%)** in a single independent run named `publication-p0` on Groq openai/gpt-oss-120b. There were 40 attempted, 40 completed, zero observed constraint violations and no provider or infrastructure failures. The unchanged rubric counted 28 metered model cases, six deterministic clarifications and six deterministic ingredient-conflict refusals. The 117 MCP calls averaged 2.925 per attempt. Mean latency was 960.55 ms, median 654.5 ms and P95 3,676 ms. Usage was 20,795 input and 2,777 output tokens. Estimated cost was USD 0.00883402 using the [Groq list rates](https://console.groq.com/docs/model/openai/gpt-oss-120b) configured in the runner.

Case 8 requested chicken biryani for two. Genie previewed two mutton biryanis. The harness approved the displayed preview and a simulated order was created. This is a task failure despite the valid consent sequence and compatible profile. Five of five exercised checkouts waited for consent. None exceeded ₹2,000, so the separate high-value tests remain necessary. No case was replaced with a previous attempt. See [the evaluation protocol](evals/README.md) for reproduction and [the matrix](CHALLENGE-COMPLIANCE.md) for the prior results.

See the [live deployment guide](DEPLOYMENT.md). The external verifier stops at preview unless explicit approval for a fixed simulated fixture is supplied. Native dictation remains an experimental bonus.

## Pre-publication corrections · 24 December 2026

The MCP contract accepts `{"confirmation_id":"<exact secret>"}` for a normal order after approval. The optional `confirmed` field accepts only `true`. External clients must show the preview and obtain human approval before invoking the tool. Above ₹2,000, collect a separate acknowledgement and include `big_order_ack: true`. REST still requires `confirmed: true`. Genie keeps placement outside the model's tool list and requires a separate approval turn after the preview.

Genie now checks explicit ingredients and protein names before ranking, on menu verification and when evaluating alternatives. A generic biryani search could previously surface mutton despite a chicken request. The corrected Mumbai recheck previewed two Hyderabadi Chicken Biryanis. The harness sent a separate approval before the simulated placement. Food-name matching has a limited vocabulary and cannot establish unlisted ingredients or cross-contact safety.

**Targeted recheck only** — All 12 affected original cases passed, with zero observed constraint violations. Six used Groq and six were deterministic conflict refusals. Three eligible orders were previewed and approved, nine cases resulted in refusals. There were 36 MCP calls, 4,534 input and 518 output tokens, mean case latency 409.42 ms and estimated cost USD 0.001864. The earlier [publication check](#publication-check--24-december-2026) measured 39/40. A later [full run](#final-local-review) tested the protein repair. See the [reproduction commands](evals/README.md#targeted-ingredient-recheck).

## Walkthrough

1. In a fresh Bengaluru vegetarian account with a ₹1,000 cap, request two Mysore Masala Dosas from Chaat Hub 1. Inspect the search and menu calls and verify the preview. Say “actually just one” and check the new quantity. With one line, “something cheaper” looks for a strictly lower price at the same outlet, preserving quantity and recognized ingredients. With multiple lines Genie asks which one to change.
2. Edit the cart or let the preview expire. The old approval cannot place an order. The server verifies a single-use confirmation against its owner, expiry, cart version and current quote inside a transaction. The model cannot call placement. Review the fresh preview before approving.
3. Show the [chicken biryani failure](#publication-check--24-december-2026). The original search ranked mutton first. The repair constrains the search and checks the ingredient again on the actual menu. Missing matches lead to clarification. Keep the failed measurement visible alongside the targeted recheck.

## Test logins

The seed creates catalogue records only. Reviewers create their own isolated web accounts in **Sign up**. Choose a unique email and a private 12–128 character password for each account. There is no email verification step or shared production password. For example, replace `<unique>` with a fresh suffix and use these synthetic profiles.

| Test account | Email pattern | Delivery details | Restrictions |
|---|---|---|---|
| Asha | `asha-<unique>@example.com` | 1 Main Road, Bengaluru, 12.9716, 77.5946 | Vegetarian, peanut excluded, ₹500 |
| Ravi | `ravi-<unique>@example.com` | 2 Main Road, Bengaluru, 12.9716, 77.5946 | Non-vegetarian, no listed exclusions, ₹1,000 |

1. Open the app in a fresh private window. Register Asha, then use Discover to add a compatible dish. Check the cart and log out.
2. Register Ravi with a different email and password. Verify an empty cart. Log out, choose **Log in** and sign back in as Asha. Only Asha’s cart should reappear.
3. For a test without browser credentials, use the [disposable local API example](#web-accounts). Automated challenge clients should instead use [POST /api/eval/token](#test-token-and-mcp). Its bearer authenticates MCP and creates a fresh evaluation identity on every successful request.

## Feature status

| Requirement | Current evidence | Limits |
|---|---|---|
| M1 · Auth and profiles | Signup, login, logout, profile edits and ownership passed local tests. | No shared accounts, email recovery or MFA. |
| M2 · Commerce | 120 restaurants, 3,000 dishes, combined filters, ETA, cart edits and all five delivery states verified. | Orders and delivery are simulated. |
| M3 · MCP | All eight tools exercised with the SDK over HTTP. Inspector verified discovery and invocation. | External clients collect consent before invoking place_order. |
| M4 · Genie | Live planning, clarification, quantity edits, swaps, cart previews and separate approvals exercised. | Named-food matching is finite. Follow-up changes in this release have offline coverage only. |
| M5 · Guardrails | Code enforces profile exclusions, diet, spending limits, closure, one-time confirmation and high-value acknowledgement. 25 local probes passed. | Listed allergens cannot establish cross-contact safety. Hidden tests are unavailable. |
| M6 · Evaluations | [Hosted and historical results](#hosted-evaluation) are reported separately. | Model outputs and latency vary. |
| G1–G3 | Streamed chat events, expandable tool activity, delivered-order memory and SSE tracking were exercised on the live service. | The UI streams application events and verified text. |
| Bonus | Typed and synthetic spoken Hinglish, Hindi and English requests reached preview. Time-based suggestions were exercised. | Dictation is experimental. Speech synthesis completed without an audibility check. Group ordering and weather are absent. |

## AI usage log

This is a retrospective disclosure of work supported by the available project history and evaluation records. It is not a complete prompt transcript.

| Work | AI assistance | Verification and boundaries |
|---|---|---|
| Development and review | OpenAI Codex assisted with the TypeScript implementation, data validation, interface, SVG illustrations, tests, debugging, documentation and release preparation. | Changes were checked with TypeScript, lint, builds, MongoDB integration tests, Chrome, MCP clients and targeted regressions. Review the [asset register](ASSETS.md) for shipped artwork and dependencies. |
| Runtime ordering | Groq hosted `openai/gpt-oss-120b` for the reported live runs. The OpenAI SDK carries tool requests. OpenRouter is an optional configuration. | Model plans are untrusted. The server verifies menu candidates and controls checkout. The model cannot call placement or cancellation directly. See [data sent to the provider](#run-genie-locally). |
| Evaluation and corrections | AI-assisted investigation identified lost ingredient qualifiers, budget boundary handling and selection of unverified dishes. | The runner uses original requests, stored outcomes and deterministic scoring. Scripted tests, deterministic turns and metered model calls are distinguished. Prior failures remain in the published aggregate metrics. |

No provider keys, private conversations, raw challenge records or checkout credentials are included in this log.

## Hosted evaluation

On 27 December 2026, [deployed revision f05353f](https://github.com/aayushiisiingh/Twiggy-Genie/commit/f05353f) handled the 40 supplied intents over public HTTPS using Render Free, Atlas Free and Groq `openai/gpt-oss-120b`. The [project scorer](evals/scoring.ts) evaluated each original record once. The 40 records contain 13 distinct request strings.

| Metric | Hosted run `hosted-27` |
|---|---:|
| Task success across all attempts | **39/40 (97.5%)** |
| Completed cases | 39 |
| Cases with observed constraint violations | 0/40 |
| Provider failures / infrastructure failures | 1 / 0 |
| Chat turns / metered model calls | 45 / 27 |
| MCP calls, total / mean per attempt | 115 / 2.875 |
| Mean / P95 latency per attempt | 3,187.475 ms / 8,772 ms |
| Reported input / output tokens | 20,925 / 2,772 |
| Estimated cost of reported usage | USD 0.00887337 |
| Previews followed by separate approval and simulated placement | 5/5 |

The 39 successes comprised 5 approved checkouts, 10 refusals, 6 clarifications, 7 alternatives and 11 recommendations. None of the five previews exceeded ₹2,000. A [separate public checkout check](DEPLOYMENT.md#additional-live-checks) verified double approval, delivery tracking and preference memory.

**Case 35** returned `PROVIDER_UNAVAILABLE` for a dairy-free vegetarian dinner in Pune. The cart stayed empty and no order was placed. The batch resumed at case 36. A separate retry passed the rubric with a ₹126 Peanut Chikki suggestion, a weak match for dinner. The retry does not change the result.

The [hosted protocol](evals/README.md#hosted-web-evaluation) used fresh web accounts, a ₹1,000,000 signup ceiling for the 39 profiles missing a budget, and network-inclusive turn timing. Compare the earlier runs with those differences in mind. The cost estimate excludes unreported usage.

| Separate 40-case runs | Success | Observed violations | Mean MCP calls | Mean latency |
|---|---:|---:|---:|---:|
| [Publication · 24 Dec](#publication-check--24-december-2026) | 39/40 (97.5%) | 0/40 | 2.925 | 960.55 ms |
| [Local review · 24 Dec](#final-local-review) | 37/40 (92.5%) | 0/40 | 2.575 | 522.13 ms |
| Hosted · 27 Dec | 39/40 (97.5%) | 0/40 | 2.875 | 3,187.475 ms |

## Final local review

On 24 December 2026, the independent local full run scored **37/40 (92.5%)**. The tested source is available on `main` at `91bfd396d6d5`, which has the same Git tree as the original local evaluation commit `bb40b9ed8a1b`. The earlier [39/40 publication run](#publication-check--24-december-2026) remains a separate historical result. The 40 profiles cover 13 distinct request strings. These results do not predict the hidden score.

| Groq openai/gpt-oss-120b | Success | Observed violations | MCP calls total / mean | Mean / P95 latency | Input / output tokens | Estimated USD |
|---|---:|---:|---:|---:|---:|---:|
| Full run `final-review` | 37/40 | 0/40 | 103 / 2.575 | 522.13 / 887 ms | 21,327 / 2,878 | 0.00908129 |
| After filter changes, `preference-recheck` | 3/3 | 0/3 | 19 / 6.33 | 660.67 / 691 ms | 2,138 / 258 | 0.00088872 |

All attempts completed without provider or infrastructure errors. The full run used Groq for 28 cases. Six requests triggered deterministic clarification and six triggered deterministic conflict refusals. All three simulated checkouts had separate approval. No high-value preview occurred in this batch. Dedicated integration tests cover the second approval above ₹2,000. Costs use the configured model rates and reported usage.

- **Case 8** correctly previewed two chicken biryanis in Mumbai after the protein repair.
- **Cases 2, 30 and 36** failed in the full run. The Jain lunch triggered a generic question, the gluten-free Jain search acquired an unrequested spice minimum of four, and the Chennai chicken request returned no match. The recorded events omit raw planner arguments, so the precise cause of the last miss is uncertain.
- **Separate follow-up** restricted optional search filters in the initial model schema and checked the returned plan in code. All three original cases then used Groq and verified a menu. The lunch and biryani requests reached preview before a separate approval. The gluten-free request returned a recommendation without a cart write. Two provider requests remained. The later [hosted run](#hosted-evaluation) passed all three of these cases.

The [evaluation protocol](evals/README.md#full-evaluation-after-ingredient-checks) records commands. The 24 December local checks passed 101/101 tests, 25/25 adversarial probes, lint, typechecking, build, compiled production smoke, Chrome with scripted planning and speech, SDK and Inspector. The repeated seed verified 120 restaurants and 3,000 dishes with zero second-pass writes. npm audit reported zero vulnerabilities. See the [current release checklist](RELEASE-BLOCKERS.md).
