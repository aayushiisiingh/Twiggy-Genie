# Twiggy Genie release checklist

**24 December 2026 · Hold public release.** The configured GitHub repository was publicly visible but empty at review. The project remains local. No code was pushed, service purchased, database provisioned, deployment started or submission made. The [evidence matrix](CHALLENGE-COMPLIANCE.md) records the checks. Follow the [deployment guide](DEPLOYMENT.md) only after authorization.

## Submission checklist

| Official condition | Status | Evidence and remaining action |
|---|---|---|
| Public repository with five genuine commit dates | FAIL | The [repository](https://github.com/aayushiisiingh/Twiggy-Genie) was public and empty at review. Local history spans one date. Resolve eligibility with the organizer and obtain approval before publishing the reviewed branch. |
| No secrets in the repository or history | PASS | The local scanner found zero matches in candidate files, built web assets and Git objects. Only the empty marker is tracked under evaluation results. A key disclosed outside Git still needs revocation and replacement. |
| Live link opens in incognito | PENDING | No hosted service exists. The [external check](DEPLOYMENT.md#5-verify-an-authorized-staging-deployment) is ready. Record the real deployment and test its HTTPS origin from a private browser. |
| README and environment example | PASS | [Local setup](README.md#local-setup), [.env.example](.env.example), [test logins](README.md#test-logins), [feature status](README.md#feature-status) and [AI usage](README.md#ai-usage-log). Testers sign up with their own passwords. |
| Architecture documentation | PASS | [Diagram](ARCHITECTURE.md#system-diagram), [data model](ARCHITECTURE.md#storage-and-consistency) and [trade-offs](ARCHITECTURE.md#design-trade-offs). |
| Exact evaluation and MCP contracts | PASS | Locally verified POST /api/eval/token, the single token field, bearer authentication at /mcp, [eight named tools](README.md#tool-contracts), real SDK calls and Inspector discovery and invocation. Public routing remains pending. |

### History investigation

The initial audit found two commits, `bb40b9e` and `8297ea7`. Both author and committer dates were 24 December 2026 in India. The repository is not shallow. Only `main` exists locally, with one worktree and no stash. The reflogs point to the same commits. Other local refs hold trees only. A full object inventory and unreachable-object search found no additional commit objects. Anonymous GitHub checks found no branches, tags, commits, Actions runs or deployments. No dates were altered.

The supplied checklist requires five days. Even with meaningful work every day from the first commit, the earliest possible fifth date is 28 December 2026. The official deadline and which dates qualify were not provided. If the deadline is earlier, disclose the shortfall and request guidance. Never create empty or backdated commits to fill the gap.

Recheck before publication with `git log --all --reflog --format='%h %aI %cI'`, `git branch -a`, `git reflog --all --format='%h %gD'`, `git fsck --full --no-reflogs --unreachable` and the [branch publication procedure](DEPLOYMENT.md#publish-only-the-reviewed-branch).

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
