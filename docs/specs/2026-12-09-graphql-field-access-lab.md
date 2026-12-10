# GraphQL field access lab build spec

**Status:** draft **Owner:** curtismu7 **Tier:** 1, Demo prototype

Contract: the owner's GraphQL spec and handoff of 2026-12-09. The handoff explicitly permits the Mock build with unknowns marked as assumptions; this supersedes its Phase 0 sequencing. This local-only build does not register the shelf, board, proxy or repository.

## Goal
Show how application policy, a matched access-policy rule and an agent key narrow field access for an invented PingAir booking service. Mock refusal wording is based only on the recorded measurements.

## Acceptance criteria (each a runnable check)
1. A pure `graphql`-parser policy engine checks root allow-lists, bare and dotted denials, introspection options, depth, aliases, root fields and directives, through inline fields, named fragments and aliases. Access rules and key rules only narrow the application. Recorded messages are exact; unobserved wording is identified as an assumption.
2. All nine prescribed presets have per-field allowed/blocked decisions and the deciding layer visible in the lab's own view. Editing any layer changes the applicable result; Reset returns to the baseline and clears runs and chat.
3. Console is first; Show details opens one mounted Agent + Evidence view with five shared evidence views. Presets fill and send immediately, typed input requires Send, busy submissions are rejected and the shared Ping waiting mark is shown.
4. Mock and Real have truthful mode notices and the same run. Real sends the query to the configured door with its authorization; 422 quotes the gateway, 502 can mean the policy passed while its backend is unreachable. Upstreams are entirely stubbed in tests; the credential is never returned, logged or traced. Missing Real configuration returns 409 and explains why Real is locked.
5. The server binds only to loopback and checks Host and same-origin writes. Netguard permits only the configured door origin during a Real request. The local Docker service exposes `demo-health/1`; doctor, Reset, talk track, content pack, shelf entry file and standard checks are included.

## Unhappy paths
Empty/oversize or malformed query; excessive depth and two operations; unknown schema fields; introspection; backend timeout or other error (fail closed, except the measured placeholder-backend 502 behavior); missing/revoked key; partial-data refusal; duplicate Send; invalid rule entries; repeated Reset and stale responses.

## Out of scope
Tenant or cluster changes, live Real calls, LLM calls, a new GitHub repository, shelf/proxy/submodule/board registration, merging, and unmeasured claims about the product.

## Protected / must not break
Unedited shared kits and their byte pins; never expose agent credentials; names preserve their case; no real outbound network in Mock; no identifiers copied from other projects.

## BLOCKED
- **Owner: can the three GraphQL Privilege doors, two agent keys and in-cluster backend be created?** No live Real is possible until these exist.
- **Owner: can the shared, merged Console first-viewport implementation be consumed once available?** Browser geometry will be measured rather than assumed; the vendored kit will not be edited to patch a viewport problem.

## Verification plan
Tests-first core, web, integration commits with the evidence in each commit. Full isolated `npm ci`, Node 26 tests, build, doctor, content validation, conformance, Gitleaks and history scans. Browser exercise of every preset, Reset/edits, modes with a local stub, desktop/phone in both palettes, long and empty input. Isolated Docker start and health/info checks. Independent exact-diff review. No deployment or live Real.
