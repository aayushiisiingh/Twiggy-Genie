# Twiggy Genie release checklist

**27 December 2026 · Deployed, submission pending.** The [live demo](https://twiggy-genie-jaba.onrender.com) runs [f05353f](https://github.com/aayushiisiingh/Twiggy-Genie/commit/f05353f). [Hosted CI](https://github.com/aayushiisiingh/Twiggy-Genie/actions/runs/52067186871) passed for this revision.

## Submission checklist

| Official condition | Status | Evidence and remaining action |
|---|---|---|
| Public repository | PASS | [Public main](https://github.com/aayushiisiingh/Twiggy-Genie) is available. Commit-day coverage is optional under the clarified checklist. |
| No secrets in the repository or history | PASS | The local scanner found zero matches in candidate files, built web assets and Git objects. Only the empty marker is tracked under evaluation results. The previously disclosed key was revoked. |
| Live link opens in incognito | PASS | The [hosted verification](DEPLOYMENT.md#hosted-verification) used a clean Chrome context. Signup, secure session, metered Genie preview, empty order history and logout passed. |
| README and environment example | PASS | [Local setup](README.md#local-setup), [.env.example](.env.example), [test logins](README.md#test-logins), [feature status](README.md#feature-status) and [AI usage](README.md#ai-usage-log). Testers sign up with their own passwords. |
| Architecture documentation | PASS | [Diagram](ARCHITECTURE.md#system-diagram), [data model](ARCHITECTURE.md#storage-and-consistency) and [trade-offs](ARCHITECTURE.md#design-trade-offs). |
| Exact evaluation and MCP contracts | PASS | Locally verified POST /api/eval/token, the single token field, bearer authentication at /mcp, [eight named tools](README.md#tool-contracts), real SDK calls and Inspector discovery and invocation. Public routing and SDK discovery passed through preview. |

### Submission timing

The supplied deadline is **27 December 2026 at 11:59 PM IST**. Preserve original timestamps. Check the public repository creation time against the official brief unlock separately.

## P0 · Source and eligibility

- [x] **Keep restricted inputs private.** The original field guide gives seeding and evaluation instructions. No explicit public redistribution grant was established. The dataset, ZIP archives, raw and scored traces, legacy screenshots and retired images are ignored. Fresh acquisition, seven SHA-256 checks, corruption rejection, clean extraction and repeated seed passed. See [DATASET.md](DATASET.md). Retain the exclusions.
- [x] **Clear frontend assets.** Replaced both JPEGs with original SVGs. The old JPEGs and prior screenshots remain local. The build includes both OFL licenses and the icon attributions. See [ASSETS.md](ASSETS.md).
- [x] **Scan the publication candidates.** The scanner checks credential patterns in working files, the built web bundle and Git objects. It rejects private paths or pinned dataset contents in the index or history. Six local dataset blobs were outside the index and commit history during review. Push only the reviewed branch. Never distribute the working directory or local Git database.
- [x] **Rotate the Groq credential.** The exposed key was revoked and its replacement configured privately on Render. Local development requires a separate valid key.
- [ ] **Confirm timing and eligibility.** GitHub reported creation on 24 December 2026 at 09:28:47 UTC. Confirm the official unlock time from the challenge dashboard.

## Hosted service and operational follow-up

- [x] **Prepare the production package.** [render.yaml](render.yaml) validates against the [Render schema](https://render.com/schema/render.yaml.json). A configurable bind address, same-origin static delivery, explicit proxy setting, compiled production seed and HTTPS verification script are implemented. Both preview-only and opt-in simulated checkout checks passed through a local TLS proxy.
- [x] **Provision the free service.** Render Free connects to Atlas Free with a database-scoped user and two approved regional outbound ranges. The seed wrote 120 restaurants and 3,000 dishes.
- [x] **Verify public traffic through preview.** HTTPS, health, readiness, token issuance, MCP authentication, menu and cart calls, and live Genie passed.
- [ ] **Operational follow-up.** Check proxy attribution, backup and restore, alerting and quota.
- [x] **Verify live simulated checkout and public SSE.** [Additional checks](DEPLOYMENT.md#additional-live-checks) passed double approval, tracking, cancellation and delivered-order memory.

## P1 · Before submission

- [x] **Run a complete fresh evaluation.** One independent publication-p0 batch completed all 40, with 39 successful and zero observed constraint violations. Preserved the earlier 37/40, 35/40 and targeted 10/10 evidence separately. No case was dropped. The suite passed 91/91, independent probes 25/25, and Inspector verified listing and invocation.
- [x] **Correct the case 8 substitution.** Genie now checks named ingredients before selecting a ranked result and again on menu verification. The original 39/40 measurement remains historical. A targeted rerun is separate.
- [x] **Measure the protein repair across the full dataset.** The [final local review](README.md#final-local-review) completed 40/40 cases, with 37 successes and no recorded violations. All 23 earlier result files retained their SHA-256 digests. The three misses passed a separate live recheck after the filter changes. The updated suite passed 101/101 and the adversarial checks passed 25/25.
- [x] **Measure the deployed revision.** [Hosted evaluation](README.md#hosted-evaluation) passed 39/40 (97.5%) with zero observed violations. The case 35 provider failure remains counted. Monitor availability and improve meal suitability. The separate retry suggested a snack for dinner.
- [x] **Verify hosted CI.** The public spice and voice commits passed on Ubuntu. Seed verification now runs before parallel tests to avoid competing MongoDB binary downloads. Check each subsequent revision by its exact hash.
- [ ] **Finish operations and handoff.** Monitor database and provider errors, quota, order lag and stream disconnects. Test restart, restore and rollback. Set retention and recovery procedures. Confirm walkthrough materials, actual public URLs, challenge requirements and separate submission authorization.

## P2 · Optional quality work

- [ ] **Physical-device voice checks are optional.** Three earlier virtual-microphone samples reached preview using Groq Whisper. Browser-native recognition remains experimental. Speech synthesis emitted completion events, with audibility unverified. Dictation always requires review and a separate send.
- [ ] Expand device, clipboard, accessibility, multilingual and ingredient-substitution checks. Do not claim group ordering or weather suggestions. These are outside scope.
