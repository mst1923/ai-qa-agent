# AI QA Agent

Local-first, Codex-assisted QA platform. Playwright Test runs accepted tests deterministically; the repository skill in `.agents/skills/qa-agent` guides interactive planning and review. M0 and M1 of the [master prompt](AI_QA_Agent_Codex_Master_Prompt.md) are accepted. M2–M5 have implemented components and open gates recorded in [PLAN.md](PLAN.md).

## Requirements and setup

Node.js 24 and npm 12 are verified locally. From a clean checkout:

```powershell
npm ci
npx playwright install chromium
npm run lint
npm run typecheck
npm run unit
npm run dashboard:build
```

Playwright 1.66.1 is pinned in the lockfile. On the current Windows machine, the bundled Chromium download did not finish, so UI acceptance was run with installed Google Chrome:

```powershell
$env:QA_BROWSER_CHANNEL='chrome'
```

Windows is the required local and CI platform. API tests do not need a browser. The demo servers bind to `127.0.0.1` and are started and stopped by `qa run`.

## Commands

```powershell
npm run qa -- app list
npm run qa -- app add --id sample-app --name 'Sample App' --url 'https://staging.example.test'
npm run qa -- app validate --app demo-alpha
npm run qa -- catalog validate --app demo-alpha
npm run qa -- list --app demo-alpha
npm run qa -- discover --app demo-alpha --env local
npm run qa -- plan --app demo-alpha
npm run qa -- plan create --file <initial-plan.json>
npm run qa -- run --app demo-alpha --env local --suite smoke --project chromium
npm run qa -- run --app demo-alpha --env local --suite api --project api
npm run qa -- run --app demo-alpha --env local --test ALPHA-API-001 --project api
npm run qa -- run --app demo-beta --env local --tag '@api' --project api
npm run qa -- run --app demo-alpha --env local --role member --project chromium
npm run qa -- rerun --app demo-alpha --run <run-id> --failed
npm run qa -- report --app demo-alpha --run <run-id>
npm run qa -- diagnose --app demo-alpha --run <failed-run-id>
npm run qa -- propose-repair --app demo-alpha --run <failed-run-id> --test ALPHA-API-001
npm run qa -- import --app demo-alpha --env local --file apps/demo-alpha/recordings/sanitized/create-item.spec.ts
npm run qa -- workflow convert --app demo-alpha --env local --draft apps/demo-alpha/recordings/drafts/create-item.spec-ece8d2fc632f.ts --id ALPHA-UI-003 --title 'Create a recorded task' --suite regression --tags '@regression,@feature-tasks' --save
npm run qa -- workflow save --file <typed-draft.json>
npm run qa -- workflow preview --app demo-beta --id BETA-UI-002
npm run qa -- workflow validate --app demo-beta --id BETA-UI-002
npm run qa -- workflow approve --app demo-beta --id BETA-UI-002 --fingerprint <preview-sha256> --reviewed
npm run qa -- record --app demo-alpha --env local
npm run qa -- auth capture --app demo-alpha --env local --role member
npm run qa -- artifacts prune --app demo-alpha --days 30
npm run qa -- artifacts prune --app demo-alpha --days 30 --apply --yes
npm run evidence:export
npm run verify:fresh
npm run dashboard:test
npm run eval:agents
npm run eval:mcp
npm run eval:native-planner
npm run dashboard
```

Quote tags beginning with `@` in PowerShell. A successful run exits 0, a test failure exits 1, invalid input exits 2, and a cancelled CLI run exits 130. Run evidence and a per-run `manifest.json` are under ignored `.qa-artifacts/<app-id>/<run-id>/`. Each completed run has JSON and HTML reports; CI runs also write JUnit. Failed reruns read the specified manifest, preserving earlier evidence. A same-app lock prevents concurrent local demo runs. Different apps use separate ports, catalogs, tests and artifact directories.

To exercise the controlled defect and saved failed rerun:

```powershell
$env:QA_DEMO_FAULT='drop-item'
npm run qa -- run --app demo-alpha --env local --suite api --project api
Remove-Item Env:QA_DEMO_FAULT
npm run qa -- rerun --app demo-alpha --run <failed-run-id> --failed
```

The first command should fail because a created item is not persisted. The rerun should pass, while the original manifest and trace remain available. `npm run eval` repeats catalog, scope, injection and seeded-fault checks against the two fixture apps. It requires a working Chromium browser or `QA_BROWSER_CHANNEL=chrome`.

## Scope and design

`apps/<id>/qa.config.json` defines approved environments and origins. `catalog/catalog.json` owns stable IDs, suites and metadata; each case maps to one canonical `.spec.ts` and is checked against Playwright discovery. `packages/core` validates profiles and catalogs, `packages/runner` selects tests and writes manifests, `packages/cli` exposes operations, and `packages/server` plus `packages/dashboard` provide a loopback UI. `demo` contains two versioned local applications and a third controlled onboarding fixture; alpha also has a local OIDC provider and task board. No external application is registered.

The dashboard binds only to `127.0.0.1:4173`, checks Host and Origin, and requires a per-process CSRF token for commands. Its browser tests cover navigation, suite order persistence by pointer and keyboard, structured draft approval, API run control, request rejection, and the complete local onboarding path. That path adds a temporary Gamma Journal app, saves a requirement-backed initial plan, creates and approves a typed workflow, runs it, inspects a seeded failure, and reruns the saved failed ID. Run selection supports suite, tag, role, test ID, environment and project; cancellation records a distinct outcome. Run `npm run dashboard:test` after building; it starts and stops the local server. Set `QA_BROWSER_CHANNEL=chrome` when using installed Chrome.

`discover` visits only the configured entry page and saves observed data separately from requirements. `plan` validates versioned coverage matrices. A newly registered app can save one operator-authored requirement and proposed UI row through the Coverage view or `plan create`; this initializes empty smoke and regression suites. The saved expected result must come from the approved requirement. `generate` requires an interactive Codex session with the repository skill; the CLI does not invoke a model. Raw codegen output is ignored. `import` parses a sanitized TypeScript file without running it and creates an untrusted draft under `recordings/drafts`. `workflow convert` accepts only an integrity-checked imported draft from the selected app and converts a strict subset of literal navigation, fill, click and visible assertions. It rejects unsupported statements instead of dropping them. `--save` writes a typed draft for a proposed UI coverage row. The dashboard Workflow view provides the same conversion and lets the operator edit steps. Preview shows exact generated TypeScript and a fingerprint; local demo validation executes it in isolation. Approval requires that same fingerprint and a passing validation, then adds a canonical spec, catalog case and covered plan row. The manual `auth capture` command requires an interactive headed terminal and stores sensitive state under ignored `.qa-artifacts/auth`.

Current limits: no general OpenAPI importer, GraphQL adapter, SAML provider, or dashboard team SSO. Typed workflow validation and approval currently support only the controlled local demo apps. Codegen constructs outside the supported subset require manual review and a custom test. The operator reported headed codegen and manual state capture verified on an interactive Windows desktop. Windows GitHub Actions has passed the standard gates from a remote checkout; production pushes also run both regression suites. Linux execution is outside the requested release gate. `verify:fresh` has passed from an independent local copy with an offline lockfile install. Local artifacts are pruned only by the explicit preview/apply command. CI uploads only allowlisted run summaries from `.qa-artifacts/ci-export`, without raw traces, screenshots, headers or failure bodies. The generated Playwright agents live in `.codex/agents`; repository policy lives separately in `AGENTS.md` and the `qa-agent` skill. Never accept a healer skip or weakened assertion solely to make a run pass.

`npm run eval:agents` is an explicit, local model evaluation requiring a logged-in Codex CLI (`codex login`). It makes five bounded role calls across the two demos, with isolated read-only workspaces, structured output, no subagents or web search, a two-minute limit per call, and a reject-on-tool-use rule. The grader checks grounded plans, typed workflows, actual isolated Playwright passes, the alpha seeded defect, healer diagnosis, and unchanged accepted files. It writes its summary to ignored `.qa-artifacts/agent-eval`. The normal `npm run eval` remains deterministic and does not invoke a model. The live evaluation passed all five roles on the controlled demos after the generator step contract and planner response schema were clarified. The seeded alpha defect caused the generated assertion to fail as intended. The harness restores tracked draft JSON files after each run; model output and Playwright evidence remain in ignored artifacts.

`npm run eval:mcp` exercises the installed Playwright Test MCP server against an isolated Alpha Tasks workspace. It checks planner and generator setup, page snapshot, the registered-origin boundary, plan and test writes within the isolated directory, and execution of that scoped test. It starts and stops the local demo server and leaves a summary under ignored `.qa-artifacts/native-mcp`. Use `QA_BROWSER_CHANNEL=chrome` on this machine. CI uses its installed bundled Chromium. This deterministic check does not invoke Codex custom agents; their live MCP behavior remains a separate gate. [Current Codex custom agents inherit MCP configuration from the parent session](https://learn.chatgpt.com/docs/agent-configuration/subagents), so the generated agent TOML files alone do not enable it.

`npm run eval:native-planner` is the opt-in live custom-agent probe. It requires the signed-in Codex CLI and a working browser. The script creates an ignored isolated workspace, configures the parent Codex session with only the planner's MCP tools, starts the registered local demo, and asks the generated `playwright_test_planner` agent to save a grounded draft. It checks the plan and accepted source hashes, saves Codex events for agent identity review, then stops the demo. Run `npm run eval:native-planner -- --prepare-only` to validate configuration without model calls. The live agent invocation and event review have not yet been completed; generator and healer custom-agent invocation remain pending.

## Codex workflow

In an interactive Codex session, invoke the `qa-agent` repository skill and select a registered app. Validate first, read its requirements and catalog, draft a grounded coverage plan, review proposed tests, then use the deterministic CLI. The skill does not require an extra LLM API key. Regenerate the upstream Playwright agents with `npx playwright init-agents --loop=codex --config apps/demo-alpha/playwright.config.ts --project chromium` after upgrading Playwright, while preserving the custom policy files.
