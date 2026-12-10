# Public identifier and proxy safety — shipping spec

## What and for whom
Make `docs/measured-2026-12-09.md` safe for the public GraphQL field access lab without changing its product observations. Colleagues need the measured behavior, not a private application hostname. Admit only the shared local proxy's fixed named-Host route so its page and same-origin API writes work.

## Acceptance criteria
- Replace the internal application hostname with a neutral placeholder while preserving the URL shape and port observation.
- Add an explicit scan note distinguishing the clean current tracked tree from the pre-existing history finding, with reproducible commands and counts that never reveal secrets.
- The repository's ordinary tests, build, content validation, pins, doctor, conformance and attribution checks pass.
- A request with the exact fixed shared-proxy Host succeeds on `/api/info`; its POST with a matching Origin succeeds; arbitrary non-loopback Hosts and cross-origin writes still fail. The new proxy test fails before the allowlist change.
- Gitleaks covers the full history with redacted output; the built-in host/UUID scanner covers tracked files. The owner-provided forbidden-string list is neither read nor printed.

## Unhappy paths
- If any private identifier remains, do not publish: remove it and rerun both current-tree and history scans.
- The CI `forbidden-strings` job cannot pass until the owner configures the repository secret; record `BLOCKED: owner` rather than weakening or bypassing the job.
- No live tenant or live Real request is needed or permitted for this redaction and proxy-header change.

## Out of scope
No unrelated behavior, UI, policy, dependency, credential, submodule, merge, deployment or secret change. The only behavior change is the specified Host/Origin handling and its regression tests. The shelf and meta integration live in their own PRs.
