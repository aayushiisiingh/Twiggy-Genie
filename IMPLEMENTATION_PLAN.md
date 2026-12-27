# Implementation plan

## Phase 1 · Foundation delivered

Dataset audit and repeatable seed, six indexed models, shared contracts, eval identity, authenticated SDK discovery, health UI, local development and CI configuration. Verification commands are in the README. Preserved in Phase 2.

## Phase 2 · Identity delivered

Signup and onboarding, web sessions, MCP credential rotation, owner-scoped reads, evaluated profiles with synthetic locations, revision-bound confirmation invalidation and dietary cart checks.

## Phase 3 · REST commerce delivered

Discovery, deterministic ETA, restrictions, transactional cart edits, preview and placement, lifecycle worker and order history. Phase 4 reuses these services through MCP. No agent runs or publication in Phase 3.

## Phase 4 · Remote MCP execution delivered

All eight tools run over bearer-authenticated Streamable HTTP. The official SDK client exercises a simulated order end to end. Inspector CLI verifies listing and menu retrieval. Transport tests cover isolation, rejected operations, timeout and concurrent placement.

## Phase 5 · Genie integration

Persistent streaming chat uses the real MCP client and application-managed approval. Deterministic provider fixtures cover the orchestration. One live Groq smoke test with `openai/gpt-oss-120b` reached a verified preview without placement.

## Phase 6 · Responsive web application

Landing, chat, discovery, cart review, simulated SSE tracking, opt-in browser speech, revalidated preference suggestions and external MCP controls are integrated. Browser fixtures and the live model smoke run separately.

## Phase 7 · Reproducible evaluation

The [evaluation protocol](evals/README.md) and [measured results](README.md#phase-7-evaluations) cover all 40 original records, 25 local adversarial cases and separate multi-turn conversations. Raw checkpoints preserve provider failures and the two post-change batches. The compact first-turn planner retains menu verification and server-side approval.

## Phase 8 · Bonus features and readiness audit

The [audit and release checklist](docs/PRODUCTION_READINESS.md) covers browser speech, live English, Hindi and Hinglish orders, delivered preferences, India-time suggestions, real-time tracking and production-mode verification. The [live demo](https://twiggy-genie-jaba.onrender.com) passed [hosted verification](DEPLOYMENT.md#hosted-verification) on 27 December 2026. Challenge submission remains pending. No group-ordering or weather integration is included.

## Hosted evaluation · 27 December 2026

The [deployed evaluation](README.md#hosted-evaluation) passed 39/40 original cases. The provider failure in case 35 and the weak dinner suggestion on retry identify two follow-up areas, provider reliability and meal relevance.
