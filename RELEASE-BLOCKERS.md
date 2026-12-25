# Twiggy Genie release checklist

**26 December 2026 · Source published, deployment and submission pending.** The [public repository](https://github.com/aayushiisiingh/Twiggy-Genie) contains the project. [Hosted CI](https://github.com/aayushiisiingh/Twiggy-Genie/actions/runs/51845052978) passed on `acfb352` including the production smoke. Verify the [workflow for the exact submission revision](https://github.com/aayushiisiingh/Twiggy-Genie/actions/workflows/ci.yml). No live service is claimed.

## Submission checklist

| Official condition | Status | Evidence and remaining action |
|---|---|---|
| Public repository with five genuine commit dates | FAIL | Source is public. The branch covers 24, 25 and 26 December 2026 in India. The five-day condition remains unmet. |
| No secrets in the repository or history | PASS | The local scanner found zero matches in candidate files, built web assets and Git objects. Only the empty marker is tracked under evaluation results. A key disclosed outside Git still needs revocation and replacement. |
| Live link opens in incognito | PENDING | No hosted service exists. The [external check](DEPLOYMENT.md#5-verify-an-authorized-staging-deployment) is ready. Record the real deployment and test its HTTPS origin from a private browser. |
| README and environment example | PASS | [Local setup](README.md#local-setup), [.env.example](.env.example), [test logins](README.md#test-logins), [feature status](README.md#feature-status) and [AI usage](README.md#ai-usage-log). Testers sign up with their own passwords. |
| Architecture documentation | PASS | [Diagram](ARCHITECTURE.md#system-diagram), [data model](ARCHITECTURE.md#storage-and-consistency) and [trade-offs](ARCHITECTURE.md#design-trade-offs). |
| Exact evaluation and MCP contracts | PASS | Locally verified POST /api/eval/token, the single token field, bearer authentication at /mcp, [eight named tools](README.md#tool-contracts), real SDK calls and Inspector discovery and invocation. Public routing remains pending. |

### History investigation

The first genuine project commits date to 24 December. The local history, reflogs and available backups did not establish a commit on 22 or 23 December. Earlier private copies of the same commits do not add dates. Count dates on the submitted branch with `git log main --format='%h %aI %cI'`.

With a 27 December cutoff, even daily work from the 24th could cover at most four days. Disclose the shortfall to the organizer and request an eligibility ruling. Preserve genuine timestamps.

Use the [branch publication procedure](DEPLOYMENT.md#publish-only-the-reviewed-branch) for future authorized updates.

## P0 · Source and eligibility

- [x] **Keep restricted inputs private.** The original field guide gives seeding and evaluation instructions. No explicit public redistribution grant was established. The dataset, ZIP archives, raw and scored traces, legacy screenshots and retired images are ignored. Fresh acquisition, seven SHA-256 checks, corruption rejection, clean extraction and repeated seed passed. See [DATASET.md](DATASET.md). Retain the exclusions.
- [x] **Clear frontend assets.** Replaced both JPEGs with original SVGs. The old JPEGs and prior screenshots remain local. The build includes both OFL licenses and the icon attributions. See [ASSETS.md](ASSETS.md).
- [x] **Scan the publication candidates.** The scanner checks credential patterns in working files, the built web bundle and Git objects. It rejects private paths or pinned dataset contents in the index or history. Six local dataset blobs were outside the index and commit history during review. Push only the reviewed branch. Never distribute the working directory or local Git database.
- [ ] **Rotate the previously disclosed Groq credential.** Revoke it with the provider, check account usage, verify revocation and store the replacement server-side. A clean repository scan cannot revoke a credential. No rotation was performed.
- [ ] **Confirm timing and eligibility.** GitHub reported creation on 24 December 2026 at 09:28:47 UTC. Confirm the unlock time and how the organizer treats the missing dates.

## P0 · Before exposing a live service

- [x] **Prepare the production package.** [render.yaml](render.yaml) validates against the [Render schema](https://render.com/schema/render.yaml.json). A configurable bind address, same-origin static delivery, explicit proxy setting, compiled production seed and HTTPS verification script are implemented. Both preview-only and opt-in simulated checkout checks passed through a local TLS proxy.
- [ ] **Provision and secure staging after approval.** Review plan charges before applying the Blueprint. Use a restricted Atlas database user and network list, encrypted transport, backups and tested restore. Confirm origin, actual proxy depth, forwarded header behavior, rate limits, alerts and logging redaction. Keep the exact evaluator token route usable without human login.
- [ ] **Verify real public traffic before launch.** Use the [HTTPS commands](DEPLOYMENT.md#5-verify-an-authorized-staging-deployment) from another network. Exercise secure cookies, owner isolation, all eight tools, preview expiry, double consent, direct evaluator access, SSE and NDJSON through the real edge. A local proxy cannot certify these.

## P1 · Before submission

- [x] **Run a complete fresh evaluation.** One independent publication-p0 batch completed all 40, with 39 successful and zero observed constraint violations. Preserved the earlier 37/40, 35/40 and targeted 10/10 evidence separately. No case was dropped. The suite passed 91/91, independent probes 25/25, and Inspector verified listing and invocation.
- [x] **Correct the case 8 substitution.** Genie now checks named ingredients before selecting a ranked result and again on menu verification. The original 39/40 measurement remains historical. A targeted rerun is separate.
- [x] **Measure the protein repair across the full dataset.** The [final local review](README.md#final-local-review) completed 40/40 cases, with 37 successes and no recorded violations. All 23 earlier result files retained their SHA-256 digests. The three misses passed a separate live recheck after the filter changes. The updated suite passed 101/101 and the adversarial checks passed 25/25.
- [ ] **Remeasure before claiming any new full result.** Run a single named 40-case batch on the frozen revision only after verified rotation and sufficient quota. Keep all previous full and targeted measurements separate. The release verification used no live model calls.
- [x] **Verify hosted CI.** The public spice and voice commits passed on Ubuntu. Seed verification now runs before parallel tests to avoid competing MongoDB binary downloads. Check each subsequent revision by its exact hash.
- [ ] **Finish operations and handoff.** Monitor database and provider errors, quota, order lag and stream disconnects. Test restart, restore and rollback. Set retention and recovery procedures. Confirm walkthrough materials, actual public URLs, challenge requirements and separate submission authorization.

## P2 · Optional quality work

- [ ] **Physical-device voice checks are optional.** Three earlier virtual-microphone samples reached preview using Groq Whisper. Browser-native recognition remains experimental. Speech synthesis emitted completion events, with audibility unverified. Dictation always requires review and a separate send.
- [ ] Expand device, clipboard, accessibility, multilingual and ingredient-substitution checks. Do not claim group ordering or weather suggestions. These are outside scope.
