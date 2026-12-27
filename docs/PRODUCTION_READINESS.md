# Phase 8 production readiness · 24 December 2026

**Historical audit.** The [live demo](https://twiggy-genie-jaba.onrender.com) passed [hosted verification](../DEPLOYMENT.md#hosted-verification) on 27 December 2026. The authenticated MCP endpoint is `https://twiggy-genie-jaba.onrender.com/mcp`. See the [current checklist](../RELEASE-BLOCKERS.md) for CI, eligibility and deployment status. The application places simulated orders. It has no real checkout, payment or rider service.

## Evidence and reproduction

Use Node 24, the locked dependencies and an isolated development environment. Run the browser commands separately with port 5173 free. The production smoke starts its own compiled API and MongoDB replica set on loopback. Never give tests production customer data. The model checks use the configured Groq account.

| Check | Command | Scope |
| --- | --- | --- |
| Catalogue and CI | `npm run analyze`, `docker compose config -q`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run seed:verify`, `npm run build`, `npm audit` | Dataset, build, service tests and repeatable seed |
| Production process | `npm run test:production` | Compiled seed, startup, health, eval bearer, MCP, production cookie flags, rejected origin, a real-time order stream and memory |
| Browser | `npm run test:browser` | Desktop, tablet and mobile Chrome viewports, real API, MCP and database, deterministic model and speech fixtures |
| Speech | `npm run test:voice -- --local` | macOS, Chrome, Rishi system voice, generated phrase and temporary language pack. Only final recognized text may populate the composer |
| Languages | `npm run eval:languages` | Three fresh synthetic profiles, one real provider request per language in this audit, explicit later approval and a persisted order check |
| MCP and safety | `npm run mcp:verify -- --inspector`, `npm run eval:adversarial` | Official SDK, Inspector CLI, local attack scenarios and state checks |

The [production smoke](../apps/api/test/production.mjs) sets NODE_ENV to production and uses a placeholder HTTPS Origin header. It manually returns the cookie to the local HTTP listener. DNS, TLS, browser cookie transport, proxy streaming and the public challenge client still need staging verification. The worker uses a 1.3-second simulated step for the check. Production defaults to 30 seconds per step. No client-side clock advance is used in that test.

## Findings on 24 December 2026

- All 83 prior automated tests and three new tests passed. The new cases cover Hindi grounding and restrictions, Hinglish outlet parsing with refusal of an ungrounded dish, and catalogue eligibility at all four Indian meal boundaries.
- The three live language cases passed on two runs after correcting catalogue normalization. Groq returned a plan for each. A real filtered menu, preview, separate consent and persisted simulated order were checked for each fresh user. This sample does not measure general language accuracy.
- On macOS Chrome 159.0.8154.113 the speech synthesizer emitted start and end events. The microphone fixture used system-generated speech. Both en-IN and hi-IN recognition reached speech detection without a transcript, including tests with local recognition packs. Direct English track injection also failed to produce a transcript. No result was fabricated. The UI kept the text editable, requested a retry and issued no order. **Do not claim working voice input for release until a device returns a correct transcript.** Use `npm run test:voice -- --local --hindi` for the Hindi check or `--local --track` to isolate English input from the microphone driver.
- The Chrome regression passed with simulated recognition and synthesis, including a partial “yes” that could neither replace the draft nor place an order. Those fixtures verify UI behavior only.
- One compiled-API run received SSE events at 2, 1,706, 2,713, 4,731 and 5,750 ms after subscription. The delivered dinner dish appeared as the usual choice, the preferred cuisine matched, and reordering left the persisted order count unchanged.
- Seed readback verified 120 restaurants and 3,000 dishes with zero writes on repeat. Compose configuration, lint, typechecking, build, Inspector and the SDK client passed. The local adversarial suite passed 25/25. The npm dependency audit reported zero known vulnerabilities at check time. No hosted CI or public network test was performed.

## Outstanding release steps at the 24 December review

### Repository and secrets

- Verify the brief unlock date and eligibility for a newly created public repository. This checkout had no commits or configured Git remotes at audit time. Review dataset and asset publication rights, inspect screenshots and serialized evaluation artifacts, and scan the proposed commit and history for secrets before publishing.
- Revoke and replace the previously shared Groq credential. Keep the replacement in a server secret store. Confirm provider quota, request limits, retention settings and spend alerts. Avoid VITE-prefixed secrets. Keep local .env files ignored. Never log headers, cookies, confirmation URLs, request bodies or model credentials.
- Obtain release approval before creating a public repository, pushing files, deploying or submitting. Run GitHub Actions on a clean checkout. Protect the release branch and tag the tested revision.

### Runtime and data

- Provision a private, authenticated, transaction-capable MongoDB replica set or cluster with encrypted connections, backups and a tested restore. Scope the app database user to the intended database. Compose is a local development setup. Test replica-set writes and index readiness. The readiness endpoint only pings MongoDB.
- Set MONGODB_URI, NODE_ENV=production, WEB_ORIGIN to the exact HTTPS site origin without a path or trailing slash, PORT, GENIE_PROVIDER, GENIE_MODEL and the matching provider secret. Review pacing, model and MCP timeouts, step bounds, order interval and pricing settings in [the environment example](../.env.example).
- Build with `npm ci` and `npm run build`. Keep the workspace packages and native Argon2 dependency available at runtime. Run `node apps/api/dist/seed.js` from the project root against the intended database with the original data directory present. Back up first, verify 120 restaurants and 3,000 dishes, then verify zero writes on repeat. Start the long-running API with `npm start`.
- The API binds to 127.0.0.1. Place the reverse proxy in the same network namespace or implement and verify a controlled container bind address before using a host that requires external port binding. Preserve the local MCP callback. The simulator requires a persistent worker. Do not assume a scale-to-zero function can run it.

### Edge, security and operations

- Configure DNS and HTTPS. Serve apps/web/dist and proxy /api, /mcp, /health and /ready on the same origin. Preserve authorization, Origin, MCP headers, streaming responses and secure cookies. Never rewrite API errors to the SPA shell. Disable caching, buffering and automatic retries for mutations. Ensure the proxy allows NDJSON, MCP and SSE, with idle timeouts above the 12-second heartbeat and request limits above the configured turn deadline.
- Configure trusted proxy hops for the actual network before relying on per-IP limits. The current counters and internal delegation are process-local. Loopback traffic shares limits. Add appropriate edge controls, shared limits and monitoring before scaling. Preserve the exact POST /api/eval/token contract without a human login. Coordinate evaluator access before enabling any network allowlist. Set expiry and deletion policies for abandoned eval users, messages and orders.
- Set security headers and a microphone policy permitting only the intended origin. Review browser speech processing, accessibility, user consent, chat retention and deletion. Resolve recovery for lost accounts and uncertain PLACING states. Reconcile by persisted order before retrying anything that may have placed an order.
- Monitor readiness, provider errors and usage, MCP errors, database timeouts, overdue orders and stream disconnects. Load-test with the intended proxy and concurrency, test restart and failover, and rehearse rollback to the last validated build. Preserve account and order data on rollback.

### Staging and submission

- Verify HTTPS signup, cookie scope, logout and isolation. Run the exact evaluator token exchange and all eight MCP tools from an external client, then use Inspector against staging. Confirm high-value double acknowledgement, duplicate prevention and expired confirmation rejection. Verify chat streaming and all order transitions through the real proxy, including reconnects.
- Test real microphone audio, editing, permission denial, synthesized playback and mute on target desktop and mobile browsers with English and Hindi voices. Check mixed-language names and allergy negation. Retain typing as a fallback.
- Repeat the 40 original intents on the release candidate when quota permits. Preserve the current Phase 7 evidence. Recheck the unresolved egg-allergy alternatives and generic clarification, and distinguish the new three-language smoke results from those measurements.
- Record public UI and MCP URLs, evaluator instructions, fresh evidence and the demo walkthrough. Verify the challenge deadline and required materials, then obtain separate authorization for submission.

## Subsequent independent audit

The earlier test and evaluation counts above describe the preceding Phase 8 check. For the later 91-test run, fresh 40-case evaluation, subsequent targeted fixes, failed native recognition check and deployment gates, use the [independent matrix](../CHALLENGE-COMPLIANCE.md) and [release blockers](../RELEASE-BLOCKERS.md). The release remains on hold.


## Publication follow-up

This file records the earlier Phase 8 checks. [DEPLOYMENT.md](../DEPLOYMENT.md) now supersedes its runtime steps. Production supports a configurable bind address, serves the Vite build, runs a checksum-verified seed at startup on Render Free and tests a loopback TLS terminator. The new independent run completed 40/40 with 39 successes. See [current blockers](../RELEASE-BLOCKERS.md) before any public action. Native transcription is an experimental bonus only.

## Hosted evaluation · 27 December 2026

The [hosted run](../README.md#hosted-evaluation) passed 39/40 (97.5%) with no observed constraint violations and one provider failure. The [web protocol](../evals/README.md#hosted-web-evaluation) used session-authenticated requests and HTTPS state readbacks. The [separate live checks](../DEPLOYMENT.md#additional-live-checks) exercised high-value approval, cancellation, SSE delivery and preference memory.
