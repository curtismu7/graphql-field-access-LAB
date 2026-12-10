# graphql-field-access-LAB

Local-only Tier 1 prototype; Demo tier. Console and shared Agent + Evidence UI for a fixed PingAir GraphQL request map and three narrowing policy layers. No LLM, sign-in, tenant or live credentials.

- Run: `npm ci && npm run dev` on port 7853. Test: `npm test`; pins: `npm run pins`; build: `npm run build`; doctor: `npm run doctor`; Reset: `node scripts/reset.mjs`.
- Docker: `docker compose up --build -d` on OrbStack; compose publishes only `127.0.0.1:7853`. `server/src/index.js` serves `web/dist` after `npm run build -w web`.
- Core: `server/src/policy.js`, `booking.js`; HTTP/mode: `app.js`, `mode.js`; Real: `real.js` and `netguard.js`; evidence: `runRecord.js`, shared core `runObservability.js` and `gatewayTrace.js`. Web wiring: `web/src/App.jsx`, `FieldEvidence.jsx`, `PolicyEditor.jsx`.
- Vendored shared files are immutable; use the upstream kit and re-vendor byte-for-byte, then update pins. `33e220ebd85db348c15b4660425c9b9084e8b3ab` is the source commit. Run both Vitest configs plus Node suites; they run separately by design.
- Real requires server-only `GRAPHQL_DOOR_URL` and `GRAPHQL_AGENT_KEY`, uses only the configured door origin, fails closed except for an explicit measured-502 opt-in, and quotes only a validated 422 GraphQL refusal. No live Real test by an agent; in-process stubs only.
- Keep **lab view**/**lab assumption** labels for unmeasured composition, layer attribution and limit wording. Do not expose a key, invent tokens/logs, or claim a per-field decision from a Real response.
- No repository creation, merge, shelf registration, proxy route, deployment or credential creation without the owner. No AI-attribution text. Use an isolated worktree for subsequent edits; screenshots/logs go in `$TMPDIR`, not the repo.
