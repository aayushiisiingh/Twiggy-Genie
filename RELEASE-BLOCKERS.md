# Twiggy Genie release checklist

**24 December 2026 · Hold public release.** The configured GitHub repository was publicly visible but empty at review. The project remains local. No code was pushed, service purchased, database provisioned, deployment started or submission made. The [evidence matrix](CHALLENGE-COMPLIANCE.md) records the checks. Follow the [deployment guide](DEPLOYMENT.md) only after authorization.

## P0 · Public source publication

- [x] **Keep restricted inputs private.** The original field guide gives seeding and evaluation instructions. No explicit public redistribution grant was established. The dataset, ZIP archives, raw and scored traces, legacy screenshots and retired images are ignored. Fresh acquisition, seven SHA-256 checks, corruption rejection, clean extraction and repeated seed passed. See [DATASET.md](DATASET.md). Retain the exclusions.
- [x] **Clear frontend assets.** Replaced both JPEGs with original SVGs. The old JPEGs and prior screenshots remain local. The build includes both OFL licenses and the icon attributions. See [ASSETS.md](ASSETS.md).
- [x] **Scan the current publication candidates.** No matches in candidates, current web bundle or available Git objects. The initial public-source candidate includes the code and empty output directory marker only for evaluation outputs. Recheck the committed history before the first push. Publish selected source via Git only. Never upload the entire working directory or local Git database.
- [ ] **Rotate the previously disclosed Groq credential.** Revoke it with the provider, check account usage, verify revocation and store the replacement server-side. A clean repository scan cannot revoke a credential. No rotation was performed.
- [ ] **Confirm timing and authority.** Verify the official unlock time, deadline and repository eligibility from the challenge dashboard. GitHub reported the public repository was created on 24 December 2026 at 09:28:47 UTC. The supplied five-day commit checklist is unmet. All local commits are from 24 December and the remote has no commits. Confirm how the organizer treats this history. Do not backdate commits. Obtain explicit publication authorization. Before pushing, review the exact index and run `npm run scan:secrets` again.

## P0 · Before exposing a live service

- [x] **Prepare the production package.** [render.yaml](render.yaml) validates against the [Render schema](https://render.com/schema/render.yaml.json). A configurable bind address, same-origin static delivery, explicit proxy setting, compiled production seed and HTTPS verification script are implemented. Both preview-only and opt-in simulated checkout checks passed through a local TLS proxy.
- [ ] **Provision and secure staging after approval.** Review plan charges before applying the Blueprint. Use a restricted Atlas database user and network list, encrypted transport, backups and tested restore. Confirm origin, actual proxy depth, forwarded header behavior, rate limits, alerts and logging redaction. Keep the exact evaluator token route usable without human login.
- [ ] **Verify real public traffic before launch.** Use the [HTTPS commands](DEPLOYMENT.md#5-verify-an-authorized-staging-deployment) from another network. Exercise secure cookies, owner isolation, all eight tools, preview expiry, double consent, direct evaluator access, SSE and NDJSON through the real edge. A local proxy cannot certify these.

## P1 · Before submission

- [x] **Run a complete fresh evaluation.** One independent publication-p0 batch completed all 40, with 39 successful and zero observed constraint violations. Preserved the earlier 37/40, 35/40 and targeted 10/10 evidence separately. No case was dropped. The suite passed 91/91, independent probes 25/25, and Inspector verified listing and invocation.
- [x] **Correct the case 8 substitution.** Genie now checks named ingredients before selecting a ranked result and again on menu verification. The original 39/40 measurement remains historical. A targeted rerun is separate.
- [x] **Measure the protein repair across the full dataset.** The [final local review](README.md#final-local-review) completed 40/40 cases, with 37 successes and no recorded violations. All 23 earlier result files retained their SHA-256 digests. The three misses passed a separate live recheck after the filter changes. The updated suite passed 101/101 and the adversarial checks passed 25/25.
- [ ] **Remeasure the frozen application after the filter changes** before claiming a new full result. Only two provider requests remained at the last live response. Use a fresh credential, sufficient quota and an unused run name. Keep the three-case result separate.
- [ ] **Verify hosted CI.** The local clean copy passed. Check Ubuntu Actions on an authorized repository, record the exact commit, retain aggregate evidence and limit workflow permissions. The pipeline downloads and validates inputs, runs tests, builds and scans. Never supply provider keys to untrusted jobs.
- [ ] **Finish operations and handoff.** Monitor database and provider errors, quota, order lag and stream disconnects. Test restart, restore and rollback. Set retention and recovery procedures. Confirm walkthrough materials, actual public URLs, challenge requirements and separate submission authorization.

## P2 · Optional quality work

- [ ] **Native voice transcription is experimental and non-blocking.** The earlier native test produced no transcript. Speech synthesis completed but physical playback remains unverified. Use typing for the demo. Keep review and send separate from dictation.
- [ ] Expand device, clipboard, accessibility, multilingual and ingredient-substitution checks. Do not claim group ordering or weather suggestions. These are outside scope.
