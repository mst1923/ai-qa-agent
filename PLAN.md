# Delivery plan

## M0 — design and scaffold

Status: accepted with a local browser download limitation; verification recorded below.

- Baseline: npm workspaces for `core`, `runner`, `cli`; versioned app folders; controlled demo; later dashboard/server packages.
- Ownership: versioned JSON owns application profiles and catalog; `.spec.ts` owns executable tests; per-run manifests and Playwright evidence live in ignored `.qa-artifacts`; no database is authoritative.
- Commands: `npm run qa -- app validate`, `list`, `catalog validate`, `run`, `rerun`, `report`. Codex-assisted commands and dashboard remain later milestones.
- Threats: untrusted app text/recordings, secrets in state and artifacts, origin escape, cross-app leakage, shell injection, unsafe repair, unauthorized writes. M1 enforces schemas, app ID/path isolation, argument-array process spawning, local-only demo, and explicit test selection. Later gates add auth, origin controls, sanitization, and local API defenses.
- No real target testing without a registered scope. No credentials, payment, remote deployment, or paid service is needed for M0–M1.
- Acceptance: pinned Playwright and lockfile install; official CLI help checked; `init-agents --loop=codex` generated; typecheck; unit tests; test discovery.

## M1 — deterministic core and two demo apps

- Validate app profile and catalog against schemas and discovered tests. Reject malformed IDs, duplicate cases, unknown suite members, and path traversal.
- Run selected canonical cases by app, environment, suite, tag, project, or stable test ID. Persist a unique manifest and separate evidence directory for every run. Failed rerun selects IDs from the saved manifest.
- Serve local demo UI and REST API for alpha and beta on separate loopback ports. Execute UI and API tests with Playwright, smoke and targeted rerun. Unit and integration checks prove cross-app selection and artifacts are isolated.
- Acceptance: clean `npm ci`; `npm run typecheck`; `npm run unit`; `npm run qa -- catalog validate --app demo-alpha` and beta; `npm run qa -- run --app demo-alpha --env local --suite smoke`; API run; beta run; rerun by test ID and saved failed IDs.

## M2 — auth, API, interaction

Status: local controlled flows pass. The operator reported headed codegen and manual authentication capture verified on an interactive Windows desktop; the session artifacts were not retained in this repository.

Controlled OIDC test IdP, approved manual session path, negative auth and provisioning, API state/schema, UI drag-to-drop, codegen import and secret rejection. Headed recording is conditional on a display.

## M3 — Codex planning and review

Status: bounded discovery, plans, diagnosis, deterministic evals and reviewed typed draft promotion pass on local demos. Strict codegen-to-typed conversion passes on both demo recordings and the dashboard review flow. The opt-in role-based Codex evaluation harness and graders are implemented; live model execution is blocked until this machine's Codex CLI is logged in. Native generated Playwright agent MCP behavior remains unverified.

Bounded discovery, grounded coverage matrix, draft promotion, diagnosis and repair proposal, agent evals with injected fault and prompt injection.

## M4 — dashboard

Status: local dashboard and browser tests pass, including visual step editing, reviewed promotion and accepted execution. Full new-app flow and team SSO remain open.

Local API and React UI for onboarding, catalog/suite organization, run and evidence views; keyboard and pointer DnD; end-to-end dashboard test.

## M5 — delivery

Status: local clean install, independent fresh-copy install, lint, typecheck, unit, regression grader, cancellation, scoped retention and restricted CI evidence export pass. Windows GitHub Actions passed its standard and production-push full regression gates from a remote checkout. Linux execution is no longer a release gate. There is no database migration to exercise yet.

Windows CI, fresh-copy checks, cancellation, retention/redaction, migration/backups and version upgrade instructions.

## Verification log

2026-12-24, Windows, Node 24.16.0, npm 12.2.2, Codex CLI 0.180.0-alpha.5.1:

- M0: `npm ci` passed after lockfile refresh; Playwright 1.66.1 CLI and test/codegen/init-agents help inspected; `npx playwright init-agents --loop=codex --config apps/demo-alpha/playwright.config.ts --project chromium` generated planner, generator, healer and seed. `npx playwright install chromium` did not complete locally; installed Chrome channel was used for UI runs. No external target was accessed.
- M1: `npm run typecheck` passed; `npm run unit` passed; both catalogs validated against Playwright collection. Alpha and beta smoke UI passed with `QA_BROWSER_CHANNEL=chrome`; alpha and beta API passed; alpha targeted test ID passed; beta `@api` tag passed. A `QA_DEMO_FAULT=drop-item` run failed `ALPHA-API-001`, saved report/trace and exact failed ID; `rerun --failed` selected that ID from the saved manifest and passed with the fault removed. Artifacts remain in distinct app folders. A concurrent same-app port race was found and fixed with a run lock; the initial failed beta UI run is preserved. `app add` and `app validate` passed for a temporary third profile, then it was removed.
- M1 acceptance is limited to the tested Chrome channel on this machine. Bundled Chromium download and Linux execution remain unverified, as does a fresh remote clone outside this workspace.
- M2: `ALPHA-AUTH-001` passed local OIDC registration, existing-user sign-in, member claim, unauthorized/forbidden API responses and logout. `ALPHA-DND-001` passed actual pointer reorder, invalid drop, cross-column persistence, API parity and keyboard move. Alpha regression passed 4/4 after schema assertions were added. `npm run qa -- import ...` created a sanitized draft; unit checks rejected secret-like content, off-scope URLs and syntax errors. Headed codegen interaction and manual capture were not exercised.
- M3: alpha and beta `discover` and `plan` passed. Redirect fault returned exit 2 with scope block; injected heading remained only observed data. `npm run eval` passed two catalogs/plans, injection, scope, budget, seeded persistence defect, diagnosis and unchanged accepted test source. `diagnose` and `propose-repair` saved evidence and no assertion-weakening patch. This grades deterministic effects, not actual autonomous agent output.
- M4: React dashboard built. Browser tests passed 2/2: coverage navigation, keyboard/pointer suite reorder with persistence, API run, and cross-origin/CSRF denial. Dashboard runs save history and support cancellation, failed rerun and evidence view through fixed endpoints. New-app end-to-end approval/promotion flow is not implemented.
- M5: latest local `npm ci`, lint, typecheck, unit (7/7), dashboard build, alpha regression (4/4), beta smoke (1/1), and cancellation eval passed. `npm audit` after Vitest upgrade found 0 vulnerabilities. GitHub Actions for Linux/Windows was added but not executed; bundled Chromium installation did not complete locally. A delayed API run was cancelled and the saved manifest recorded `cancelled` with no demo ports left listening.
- M3/M4 continuation: `ALPHA-UI-002` typed draft was previewed and first failed isolated validation because list item text was incorrectly treated as an accessible name. The compiler was corrected from observed DOM evidence; the next isolated validation passed. Exact fingerprint `4513d878ecfd4ebb02a4736a3ebcac364f36536f3385e027654caaf201572cde` was reviewed and approved, catalog collection passed, targeted accepted run passed, and alpha regression passed 5/5. Dashboard browser tests passed 3/3 including beta typed step reorder, save, preview, isolated validation, approval, accepted run and evidence inspection; the temporary beta spec/catalog change was restored. The first dashboard validation attempt failed because the server process lacked the installed Chrome channel; it passed when both server and test runner used `QA_BROWSER_CHANNEL=chrome`.
- Prior local checks: `npm run lint`, `npm run typecheck`, `npm run unit` (11/11), `npm run dashboard:build`, `npm run eval`, beta catalog collection, and alpha regression (5/5) passed. Browser and agent limitations above remain.
- Generated workflow tests now enforce the registered app origin before every request and block off-scope redirects. `ALPHA-UI-002` passed its targeted run after this change; with `QA_DEMO_FAULT=redirect-external`, it failed with `net::ERR_BLOCKED_BY_CLIENT` and saved failed ID `ALPHA-UI-002` (run `7d4a14b3-e400-487b-9956-ca0b76c7f379`). The dashboard approval/run browser test passed again after the scope change. Validation and approval share the per-app lock with accepted runs.
- M5 continuation: `npm run evidence:export` produced 38 allowlisted local demo run summaries (18,534 bytes); a scan found no bearer, password, cookie or secret strings in the export. Unit tests prove failure messages, attachments and dashboard errors are omitted. `npm run verify:fresh` passed an offline `npm ci`, lint, typecheck, unit, both catalog validations, beta UI smoke and alpha API from a separate local copy, then removed that copy. Scoped retention dry-run returned zero candidates at 3650 days; unit integration proved preview preserves evidence and apply removes only an expired run in a disposable app. GitHub Actions now uploads only the restricted export; that workflow has not run here.
- The dashboard JSON reporter was exercised locally with `PLAYWRIGHT_JSON_OUTPUT_FILE`; restricted export produced `dashboard.json` with one expected pass and zero unexpected results. The latest local unit suite passed 14/14; lint and typecheck passed after the M5 implementation.
- Linux execution remains unverified locally: `wsl --list --quiet` returned `Wsl/E_ACCESSDENIED`, and Docker CLI was present but no daemon was available (`docker info` could not connect). GitHub Actions has not run because these workspace changes are not published.
- Owner narrowed the required release platform to Windows. The workflow now has one Windows job with install, lint, typecheck, unit, catalog collection, alpha/beta smoke and API runs, fault evaluation, dashboard browser tests, optional full regression, and restricted evidence upload. `npm run dashboard:test` passed 3/3 locally with server lifecycle controlled by the script. Remote Actions verification follows publication to the default `main` branch, which is the repository's only branch.
- First Windows Actions run for commit `03399c5` reached unit tests and failed because the retention fixture tried to create a child of the ignored `.qa-artifacts` directory before creating its parent on a fresh checkout. The fixture now creates its parent. `npm run verify:fresh` passed again from an independent copy; a new Actions run will verify the correction remotely.
- Windows Actions run [#2](https://github.com/mst1923/ai-qa-agent/actions/runs/51668738609) for `b4bb3fe` passed install, lint, typecheck, 14 unit tests, dashboard build, bundled Chromium installation, both catalogs, alpha UI/API, beta UI, seeded-fault evaluation, dashboard browser tests, and restricted evidence upload. The artifact `qa-windows-evidence` was retained for seven days. The production push policy now includes both regression suites; local alpha 5/5 and beta 2/2 passed before publication.
- Windows Actions run [#3](https://github.com/mst1923/ai-qa-agent/actions/runs/51669395611) for `c7f2b83` passed every standard step plus alpha and beta full regression and dashboard browser tests. The restricted `qa-windows-evidence` artifact uploaded successfully with seven-day retention.
- 2026-12-25 M2 operator report: headed Playwright codegen interaction and manual authentication capture completed correctly on an interactive Windows desktop. This is operator-reported verification; no sensitive recording or auth state was committed.
- 2026-12-25 M3 continuation: a strict TypeScript AST converter now maps scoped literal navigation, textbox fill, button/link click and visible heading/listitem/status assertions to typed workflow steps. It checks imported draft location and fingerprint, rejects unsupported code and leaves the result in draft state. Alpha and beta imported recordings converted and passed isolated Playwright validation. The alpha converted assertion failed under `drop-item` and passed again with the fault removed. Dashboard browser tests passed 3/3 including conversion, approval and accepted execution. The role-based model evaluation harness checks two grounded planners, two generated workflows and a healer against actual Playwright runs, the seeded fault and protected file hashes. `npm run eval:agents` stopped before the first role because Codex CLI reported `Not logged in`; no model result is claimed.
- Final local pre-publication checks for this continuation: lint, typecheck, both catalog collections, dashboard browser tests 3/3, deterministic `npm run eval`, alpha regression 5/5 and beta regression 2/2 passed with the installed Chrome channel.
- Windows Actions run [#5](https://github.com/mst1923/ai-qa-agent/actions/runs/51746986713) for `1a20390` failed one unit check on a clean checkout: Git changed the committed recording draft to CRLF while its review fingerprint was computed over LF bytes. Import and conversion now hash normalized line endings, retaining the existing fingerprint and rejecting other content changes. A unit case reproduces the CRLF checkout. Local lint, typecheck and unit 21/21 passed after the correction; the next remote run will verify it.
