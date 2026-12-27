# Deploy Twiggy Genie on Render with MongoDB Atlas

[Live demo](https://twiggy-genie-jaba.onrender.com) · [Health](https://twiggy-genie-jaba.onrender.com/health) · [Readiness](https://twiggy-genie-jaba.onrender.com/ready)

## Hosted verification

On 27 December 2026 Render deployed [f05353f](https://github.com/aayushiisiingh/Twiggy-Genie/commit/f05353f1f08cd203bc733aa2612086a1270adfb6). The production seed verified and wrote 120 restaurants and 3,000 dishes. Both Singapore outbound ranges were active in Atlas. The service account has read/write access scoped to the application database. The previous Groq key was revoked and the replacement configured on Render.

| Public check | Observed result |
|---|---|
| HTTPS | UI, `/health` and `/ready` passed. Unauthenticated MCP POST returned 401. |
| `POST https://twiggy-genie-jaba.onrender.com/api/eval/token` | Fresh token-only responses and isolated carts for all four diets, including repeated vegetarian requests. |
| `https://twiggy-genie-jaba.onrender.com/mcp` | The official SDK discovered eight tools, verified R001 and D0001 and reached a ₹343 preview with a 30-minute ETA. |
| Private Chrome context | Started signed out, registered a synthetic account, verified the secure session and received metered live Groq output for “Add one Chilli Paneer from Royal Point 3”. The ₹184 confirmation control appeared. Order history stayed empty and logout invalidated the session. |

The observed Genie sequence was `view_cart → search_restaurants → get_menu → add_to_cart → preview_order`. Both checks stopped at preview. Placement, tracking, cancellation and SSE restart recovery have separate local coverage. This smoke test did not rerun the 40-intent evaluation.

```sh
npm run verify:https -- --base=https://twiggy-genie-jaba.onrender.com --browser
```

This command creates synthetic users and consumes provider quota. [Render Free](https://render.com/docs/free) can sleep after 15 idle minutes. Open the app and wait for readiness before running timed checks. The simulator can pause during sleep.

**Cost warning** — The live service was created manually. The optional [Blueprint](render.yaml) selects paid Starter compute with a separate pre-deploy step. Applying it can incur charges.

## Additional live checks

On 27 December 2026 the [hosted evaluation](README.md#hosted-evaluation) scored **39/40 (97.5%)** with zero observed constraint violations and one provider failure. The following checks ran separately from the evaluation and the preview-only checks above.

- The public SDK fixture placed, tracked and cancelled a simulated ₹343 order. MCP Inspector verified `tools/list` and `tools/call`.
- A ₹2,058 simulated checkout required two approvals. The first left order history empty. The second created exactly one order.
- The public SSE stream delivered PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED at approximately 0.16, 28.70, 59.22, 88.71 and 119.03 seconds after subscription. The delivered dish then appeared in preference memory. The time-based section reported lunch.
- A fresh private Chrome session again reached a metered ₹184 preview, verified empty order history and logged out. No order was placed during that browser check.

## 1. Before deployment

- Complete [P0 gates](RELEASE-BLOCKERS.md). Confirm the official brief unlock time, eligibility and deadline. Review provider usage and use a dedicated server-side key. Do not put credentials in Git, CLI arguments, screenshots, build logs, URLs or Vite variables.
- Use the repository root as the work directory. Use Node 24, npm 11 and the committed lockfile. Reproduce the build below in a fresh checkout. Review the actual staged files, run `npm run scan:secrets` and check `git ls-files data docs/screenshots .local-assets evals/results`. Only evals/results/.gitkeep should appear. Confirm `git check-ignore .env` succeeds. Do not distribute a zip of the working directory or the local .git directory.
- Original challenge files and raw reports are excluded. The build fetches the [official ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) for private processing. [Dataset instructions](DATASET.md) include offline acquisition and pinned checksums. Never publish the backend build directory as a static website. Serve only apps/web/dist. Keep [asset notices](ASSETS.md) in the build.

### Publish only the reviewed branch

Record the full SHA of the reviewed `main` revision and its successful Actions run. Match that SHA to the Render deployment before testing. For subsequent authorized pushes, confirm the working tree is clean, `origin` points at the repository above, and no unexpected remote refs appeared. Review any unexpected output before proceeding.

```sh
git status --short --branch
git log main --format='%h %aI %cI'
git ls-remote --heads --tags origin
git ls-files data .env docs/screenshots .local-assets evals/results
npm run scan:secrets
git push --dry-run origin refs/heads/main:refs/heads/main
```

Only once these checks pass and publication is authorized, use `git push --set-upstream origin refs/heads/main:refs/heads/main`. Avoid force, mirror and all-ref pushes. Compare `git rev-parse HEAD` with `git ls-remote origin refs/heads/main`, check the files from a signed-out browser and require a passing GitHub Actions run for that exact revision. Review the public author metadata too. Deployment and challenge submission are separate decisions.

## 2. Prepare MongoDB Atlas

1. Use a separate project and database for staging. Choose a transaction-capable replica set or cluster near the service. Use an approved region, monitoring, backups and a tested restore. Do not point local smoke tests at Atlas.
2. Create a dedicated [Atlas database user](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/) with readWrite on the intended database only, for example twiggy_genie. The API and seed need collection and index creation, catalogue upserts and transactions. Avoid project-wide admin credentials.
3. In the [Atlas access list](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/) add only the service's [Render outbound ranges](https://render.com/docs/outbound-ip-addresses) from its Connect panel or use approved private networking. Shared ranges require strong database credentials. Never open all IPs. If the first deploy starts before ranges are available, let the seed fail closed, configure access and manually retry after checking the target.
4. Copy the Node driver SRV URI from Connect → Drivers. Insert the database name before the query string. URL-encode the generated username and password components, keep TLS verification enabled and use retryable writes and majority acknowledgement. Store the complete URI as MONGODB_URI in Render secrets only. Do not use the development localhost URI or directConnection option. Back up the intended database before reseeding.
5. Confirm the target database and backup restore procedure. Seed output should verify 120 restaurants and 3,000 dishes. A repeat on unchanged data must report zero written. Unexpected extra records fail verification. The seed preserves existing accounts and orders.

## 3. Configure the single service

For the free setup choose **New → Web Service → Public Git Repository** in Render. Use `https://github.com/aayushiisiingh/Twiggy-Genie`, branch `main`, Node, Singapore, Free, repository root and health path `/ready`. Copy the service's outbound ranges from Connect to Atlas. The API serves the compiled frontend, MCP and simulator on one origin. Internal MCP uses loopback on the actual listening port.

| Variable | Required value |
|---|---|
| NODE_VERSION and NODE_ENV | 24 and production. See [Node version selection](https://render.com/docs/node-version). |
| BIND_HOST and PORT | 0.0.0.0 and Render's injected PORT. [Render port binding](https://render.com/docs/web-services). Local default is 127.0.0.1. |
| WEB_ORIGIN | Exact public HTTPS origin, no path or trailing slash. On Render the default is [RENDER_EXTERNAL_URL](https://render.com/docs/environment-variables) when RENDER=true. For a custom domain set WEB_ORIGIN explicitly and use it consistently. |
| TRUST_PROXY_HOPS | Blueprint assumes one trusted immediate proxy. Verify that it appends or overwrites the real client IP at that depth on every ingress path, including private networking. Restrict direct access. Adjust for the actual [Express proxy topology](https://expressjs.com/en/guide/behind-proxies.html). Direct local default is 0. Never trust arbitrary forwarded headers. |
| MONGODB_URI and GROQ_API_KEY | Set both privately in the service Environment panel. Use the rotated key and verify spending and quota alerts. Update secrets through the dashboard on rotation. |
| GENIE_PROVIDER and GENIE_MODEL | groq and openai/gpt-oss-120b. |
| Timing and cost | The Blueprint sets the four bounds below. Leave both optional price variables unset unless using verified current rates. |

These are the exact non-secret values for the proposed service. Set the two secrets separately in Render. Never copy the development `.env` to production.

```dotenv
NODE_VERSION=24
NODE_ENV=production
BIND_HOST=0.0.0.0
TRUST_PROXY_HOPS=1
GENIE_PROVIDER=groq
GENIE_MODEL=openai/gpt-oss-120b
ORDER_STEP_MS=30000
MCP_TIMEOUT_MS=15000
GENIE_TIMEOUT_MS=45000
GENIE_MAX_STEPS=10
```

- `MONGODB_URI` must be the Atlas Drivers SRV string for the intended database with encoded credentials. Use database path `/twiggy_genie` and query options `retryWrites=true&w=majority`. Retain any Atlas-specific parameters. Production startup and seeding reject a missing database path before connecting. This prevents accidental use of the driver's default `test` database. Confirm the named database matches the user’s Atlas role.
- `GROQ_API_KEY` must be a fresh private key. Leave `OPENROUTER_API_KEY`, `GENIE_INPUT_USD_PER_MILLION` and `GENIE_OUTPUT_USD_PER_MILLION` unset for this configuration.
- Let Render inject `PORT`, `RENDER` and `RENDER_EXTERNAL_URL`. Leave `WEB_ORIGIN` unset for the default Render address. For a custom domain set it to the exact HTTPS origin and run the checks against that hostname. Outside Render set `WEB_ORIGIN` explicitly and supply the service port.

Keep process-local delegation and rate limiting on one instance. Test real client attribution with multiple source addresses before opening traffic. Protect eval account creation from abuse without a human login, additional body field or custom header. Keep /api/eval/token and /mcp reachable by approved evaluators. Do not log authorization, cookies, request bodies or confirmation IDs.

## 4. Exact commands

Run from the root. Free uses the build command below and a single combined start command.

**Build**
```sh
npm ci --include=dev && npm run data:fetch && npm run analyze && npm run build
```

**Start on Render Free** with explicit MONGODB_URI and NODE_ENV=production

```sh
npm run seed:production && npm start
```

Each startup verifies file checksums and replica set availability, upserts the catalogue by original ID and checks full readback. The API starts only if seeding succeeds. Keep database writes out of the build.

**Paid Blueprint only** — Use `npm run seed:production` as the pre-deploy command, then start with
```sh
npm start
```

The runtime needs workspace packages, native Argon2, apps/api/dist and apps/web/dist. Do not run Vite in production. `GET /health` reports process liveness. Render checks `GET /ready`, which returns 503 if MongoDB is disconnected or its ping fails. A three-second ping timeout leaves room for the response within [Render's five-second health check](https://render.com/docs/health-checks). Readiness does not check provider quota, worker lag or catalogue counts.

On `SIGTERM` the old instance stops accepting connections, stops its simulator and ends active order streams so browsers can reconnect and recover persisted status. The Blueprint allows [60 seconds for shutdown](https://render.com/docs/deploys) to accommodate the configured 45-second Genie deadline. Keep this margin when adjusting timeouts. During a staging rollout, check that tracking reconnects and the previous process exits cleanly.

## 5. Verify an authorized staging deployment

Ensure the public edge allows JSON requests to `POST /api/eval/token` without a browser login or interactive CAPTCHA. Preserve the application rate limits. Forward the Authorization header to `/mcp` and reject missing or invalid bearer tokens. Disable response buffering for order SSE and Genie NDJSON.

Use a separate operator checkout with npm ci --include=dev and npm run build complete. Replace the example origin with the actual authorized HTTPS origin. The check validates TLS certificates, rejects redirects, checks UI, health, readiness, unauthenticated MCP rejection, exact fresh evaluator tokens across all diets, independent carts, SDK discovery, R001, D0001, ₹343 and preview. It persists six synthetic accounts per invocation and test cart state. Tokens are never printed.

```sh
npm run verify:https -- --base=https://your-host.example
```

For the submission check, use the following variant **instead** of the default command on a machine with Google Chrome installed. It includes the same HTTPS and authenticated MCP checks, then creates one more synthetic web account. It consumes live model quota. Do not enable shell tracing or browser debug logging. Replace the placeholder with the actual public origin.

```sh
npm run verify:https -- --base=https://your-host.example --browser
```

This mode uses a fresh, nonpersistent Chrome context. It checks the landing page, signed-out state, signup, secure host-only cookie and session. Genie must return a metered NDJSON turn with cart read, search, menu, cart update and preview in sequence. The visible ₹184 approval button must appear. The check verifies empty order history and logs out without approving. It refuses `--approve-simulation` in browser mode. Synthetic accounts and carts remain for operator cleanup. A provider outage or missing usage fails the check. Record the UTC time, origin, deployed commit, command status and sanitized output. Validate the same origin manually in a new Incognito window from a second network.

Use a **lowercase actual hostname**. The default stops at preview. Only on a simulated test service, after approving the fixed single-item fixture, run the full eight-tool check. This attempts placement, tracking and cancellation and leaves test records.

```sh
npm run verify:https -- --base=https://your-host.example --approve-simulation
npm run mcp:verify -- --base=https://your-host.example --inspector
```

If a write times out, reconcile by account and order before retry. Test high-value double acknowledgement and rejection of expired, replayed and foreign confirmations separately. The [tool contracts](README.md#tool-contracts) explain exact inputs and error handling.

Use a real browser to verify secure cookies, signup, logout, profile isolation, NDJSON tool progress, cart synchronization, all five order stages and reconnects through the actual edge. Preserve authorization, MCP version and Origin headers. Disable mutation retries, caching and stream buffering. Allow idle time above the 12-second SSE heartbeat and requests longer than the Genie deadline. Monitor overdue transitions, disconnects, error rates, resource use and provider limits. Voice input is experimental and optional.

## 6. Rollback and release evidence

Record the successful revision, build logs without secrets, seed counts, separate evaluation results and client checks. If the rollout fails, stop new writes when needed, restore the last tested compatible application revision and verify /ready and the evaluator flow again. An application rollback does not undo database changes. Reconcile orders and use a tested backup only with explicit approval. Define retention and cleanup for synthetic accounts, confirmations, orders and chat. Obtain separate authorization before publishing or submitting.
