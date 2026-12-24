# Upgrade and recovery

## Playwright and dependency upgrades

1. Review the current [Playwright release notes](https://playwright.dev/docs/release-notes) and CLI help. Update the exact `@playwright/test` version in `package.json`, then run `npm install` to refresh `package-lock.json`.
2. Run `npx playwright install chromium` for the new browser revision. Keep `QA_BROWSER_CHANNEL=chrome` only as a local fallback when its browser is installed.
3. Regenerate upstream definitions with `npx playwright init-agents --loop=codex --config apps/demo-alpha/playwright.config.ts --project chromium`. Review `.codex/agents` and the seed diff. Keep `AGENTS.md` and `.agents/skills/qa-agent` separate from generated files. The upstream healer may suggest skipping a failing test; repository policy forbids accepting that without evidence and review.
4. Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm run unit`, both `qa catalog validate` commands, alpha and beta regression suites, `npm run eval`, `npm run dashboard:build` and `npm run dashboard:test`. Compare failure manifests and traces with the prior version.
5. Run `npm audit` and review any reported advisories. Do not mark the upgrade complete until the browser and tests actually run on the intended platforms.

## Local data and backups

Application profiles, requirements, plans, catalogs and accepted specs are intended to be versioned in Git. Before a schema change, record a clean commit or make a restricted copy of `apps/`, `packages/`, `templates/`, the root configuration files and `package-lock.json`. Validate both catalogs and run `npm run verify:fresh` against the proposed change. No SQLite database or schema migration exists yet. If a future schema needs migration, implement it as a separate versioned command that writes a new file, validates it, and keeps the original until the new version passes collection and smoke tests; roll back the file and code together if validation fails.

The local `.qa-artifacts` directory is derived run history and may contain sensitive evidence; it is ignored by Git. Back it up only to an approved restricted location, with access controls and a retention period. Preview retention with `npm run qa -- artifacts prune --app <id> --days 30`, then use `--apply --yes` to delete only the listed completed runs. The command leaves active runs, auth state and unrecognized directories alone. CI retains allowlisted demo run summaries for seven days. `npm run evidence:export` rebuilds `.qa-artifacts/ci-export` from local manifests and whitelisted report fields; raw traces, screenshots, headers and failure bodies stay local.

## Platform notes

Windows PowerShell:

```powershell
npm ci
npx playwright install chromium
$env:QA_BROWSER_CHANNEL='chrome' # only if using installed Chrome instead
npm run qa -- run --app demo-alpha --env local --suite smoke
```

The demo services use loopback ports 4101, 4102 and 4201; the dashboard uses 4173. The runner starts and stops only the controlled demo services. An external registered application must already be running within its approved scope. Headed codegen and manual authentication capture require an interactive desktop.
