import React, {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {WorkflowPanel} from './WorkflowPanel.js';
import {InitialPlanPanel} from './InitialPlanPanel.js';
import './style.css';

type AppSummary = {id: string; name: string; environments: string[]};
type Case = {id: string; title: string; feature: string; priority: string; tags: string[]; roles: string[]; projects: string[]};
type Catalog = {cases: Case[]; suites: Record<string, string[]>};
type Manifest = {runId: string; appId: string; environment: string; outcome: string; startedAt: string; selectedTestIds: string[]; failedTestIds: string[]; artifactPaths: {report: string}};
type Coverage = {strategy: string; smokeRationale: string; rows: {id: string; feature: string; role: string; severity: string; layer: string; scenario: string; status: string}[]};
type Discovery = {observed: {url: string; title: string; headings: string[]; inScopeLinks: {path: string; text: string}[]}; scope: {pagesVisited: number; pageBudget: number; blockedRequests: number}; uncertainty: string[]};
type Diagnosis = {findings: {testId: string; classification: string; confidence: string; actual: string; expected: string[]; evidence: string[]}[]};
type View = 'Overview' | 'Discovery' | 'Coverage' | 'Library' | 'Suites' | 'Recording' | 'Workflow' | 'Runs';
const views: View[] = ['Overview', 'Discovery', 'Coverage', 'Library', 'Suites', 'Recording', 'Workflow', 'Runs'];

function Dashboard() {
  const [csrf, setCsrf] = useState(''); const [apps, setApps] = useState<AppSummary[]>([]);
  const [appId, setAppId] = useState(''); const [environment, setEnvironment] = useState('local');
  const [view, setView] = useState<View>('Overview'); const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [coverage, setCoverage] = useState<Coverage | null>(null); const [discovery, setDiscovery] = useState<Discovery | null>(null);
  const [history, setHistory] = useState<Manifest[]>([]); const [selectedRun, setSelectedRun] = useState<Manifest | null>(null);
  const [diagnosis, setDiagnosis] = useState<Diagnosis | null>(null); const [suite, setSuite] = useState('smoke');
  const [suiteOrder, setSuiteOrder] = useState<string[]>([]); const [dragged, setDragged] = useState<string | null>(null);
  const [project, setProject] = useState(''); const [tagFilter, setTagFilter] = useState(''); const [roleFilter, setRoleFilter] = useState('');
  const [runTag, setRunTag] = useState(''); const [runRole, setRunRole] = useState(''); const [runTest, setRunTest] = useState('');
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [error, setError] = useState('');
  const [activeRunId, setActiveRunId] = useState('');
  const [newId, setNewId] = useState(''); const [newName, setNewName] = useState(''); const [newUrl, setNewUrl] = useState(''); const [authorized, setAuthorized] = useState(false);
  const [importFile, setImportFile] = useState('apps/demo-alpha/recordings/sanitized/create-item.spec.ts');

  async function api<T>(path: string, method: 'GET' | 'POST' = 'GET', data?: unknown): Promise<T> {
    const response = await fetch(path, {method, headers: method === 'POST' ? {'content-type': 'application/json', 'x-qa-csrf': csrf} : {}, body: method === 'POST' ? JSON.stringify(data) : undefined});
    const json = await response.json() as T & {error?: string};
    if (!response.ok) throw new Error(json.error ?? `HTTP ${response.status}`);
    return json;
  }
  async function refreshBootstrap() {
    const boot = await api<{csrf: string; apps: AppSummary[]}>('/api/bootstrap');
    setCsrf(boot.csrf); setApps(boot.apps); setAppId(current => current || boot.apps[0]?.id || '');
  }
  useEffect(() => { refreshBootstrap().catch(error => setError(String(error))); }, []);
  useEffect(() => {
    const app = apps.find(item => item.id === appId); if (app) setEnvironment(app.environments[0] ?? 'local');
  }, [appId, apps]);
  useEffect(() => {
    if (!appId) return;
    const q = encodeURIComponent(appId);
    Promise.allSettled([api<Catalog>(`/api/catalog?app=${q}`), api<Coverage>(`/api/plan?app=${q}`), api<Manifest[]>(`/api/history?app=${q}`)]).then(results => {
      setCatalog(results[0].status === 'fulfilled' ? results[0].value : null);
      setCoverage(results[1].status === 'fulfilled' ? results[1].value : null);
      setHistory(results[2].status === 'fulfilled' ? results[2].value : []);
      setSelectedRun(null); setDiagnosis(null);
    });
  }, [appId]);
  useEffect(() => { setSuiteOrder(catalog?.suites[suite] ?? []); }, [catalog, suite]);
  useEffect(() => {
    if (!appId || !environment) return;
    api<Discovery>(`/api/discovery?app=${encodeURIComponent(appId)}&env=${encodeURIComponent(environment)}`).then(setDiscovery).catch(() => setDiscovery(null));
  }, [appId, environment]);
  async function work<T>(label: string, action: () => Promise<T>, onResult?: (result: T) => void) {
    setBusy(true); setError(''); setMessage(label);
    try { const result = await action(); onResult?.(result); setMessage(`${label} complete`); }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); setMessage(''); }
    finally { setBusy(false); }
  }
  async function reloadHistory() { setHistory(await api<Manifest[]>(`/api/history?app=${encodeURIComponent(appId)}`)); }
  async function reloadCoverageAndCatalog() {
    const q = encodeURIComponent(appId);
    const [nextCatalog, nextCoverage] = await Promise.all([api<Catalog>(`/api/catalog?app=${q}`), api<Coverage>(`/api/plan?app=${q}`)]);
    setCatalog(nextCatalog); setCoverage(nextCoverage);
  }
  async function startRun() {
    setBusy(true); setError(''); setMessage('Running selected tests');
    try {
      const started = await api<{runId: string}>('/api/run', 'POST', {appId, environment, ...(suite ? {suite} : {}), ...(project ? {project} : {}), ...(runTag ? {tag: runTag} : {}), ...(runRole ? {role: runRole} : {}), ...(runTest ? {test: runTest} : {})});
      setActiveRunId(started.runId);
      const deadline = Date.now() + 25 * 60_000;
      while (Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 750));
        let run: Manifest; try {run = await api<Manifest>(`/api/manifest?app=${encodeURIComponent(appId)}&run=${started.runId}`);} catch {continue;}
        if (run.outcome !== 'running') {setSelectedRun(run); await reloadHistory(); setMessage(`Running selected tests complete: ${run.outcome}`); return;}
      }
      throw new Error('Run status polling timed out');
    } catch (error) {setError(error instanceof Error ? error.message : String(error)); setMessage('');}
    finally {setActiveRunId(''); setBusy(false);}
  }
  async function cancelActiveRun() {
    if (!activeRunId) return;
    try {await api('/api/cancel', 'POST', {runId: activeRunId}); setMessage('Cancellation requested');}
    catch (error) {setError(error instanceof Error ? error.message : String(error));}
  }
  async function inspectRun(run: Manifest) {
    setSelectedRun(run); setDiagnosis(null); setView('Runs');
    if (run.failedTestIds.length) await work('Diagnosing saved failure', () => api<Diagnosis>(`/api/diagnosis?app=${encodeURIComponent(appId)}&run=${run.runId}`), setDiagnosis);
  }
  function move(id: string, direction: -1 | 1) {
    setSuiteOrder(order => { const index = order.indexOf(id); const next = index + direction; if (next < 0 || next >= order.length) return order; const copy = [...order]; [copy[index], copy[next]] = [copy[next]!, copy[index]!]; return copy; });
  }
  function drop(target: string) {
    if (!dragged || dragged === target) return;
    setSuiteOrder(order => { const copy = order.filter(id => id !== dragged); const index = copy.indexOf(target); copy.splice(index, 0, dragged); return copy; }); setDragged(null);
  }
  const selectedApp = apps.find(item => item.id === appId);
  const cases = catalog?.cases.filter(item => (!tagFilter || item.tags.includes(tagFilter)) && (!roleFilter || item.roles.includes(roleFilter))) ?? [];
  return <div className="shell">
    <aside className="sidebar"><div className="brand"><div className="brand-icon">QA</div><div><strong>AI QA Agent</strong><small>Local workspace</small></div></div><div className="side-label">Workspace</div><nav aria-label="Main navigation">{views.map(item => <button key={item} className={view === item ? 'nav active' : 'nav'} onClick={() => setView(item)}>{item}</button>)}</nav><div className="sidebar-bottom">Playwright execution · Codex review</div></aside>
    <main className="main"><header className="topbar"><div><div className="eyebrow">APPLICATION WORKSPACE</div><h1>{view}</h1></div><div className="top-controls"><label>Application<select aria-label="Application" value={appId} onChange={event => setAppId(event.target.value)}>{apps.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Environment<select aria-label="Environment" value={environment} onChange={event => setEnvironment(event.target.value)}>{selectedApp?.environments.map(item => <option key={item}>{item}</option>)}</select></label></div></header>
      {error && <div className="alert error" role="alert">{error}</div>}{message && <div className="alert" role="status">{message}</div>}
      {view === 'Runs' && <section className="panel run-filters"><div className="section-head"><div><h2>Selection filters</h2><p>Choose an individual case, tag or role. Filters combine with suite and project.</p></div></div><div className="run-controls"><label>Test ID<select value={runTest} onChange={event => setRunTest(event.target.value)}><option value="">All in suite</option>{catalog?.cases.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}</select></label><label>Tag<select value={runTag} onChange={event => setRunTag(event.target.value)}><option value="">All</option>{[...new Set(catalog?.cases.flatMap(item => item.tags) ?? [])].map(tag => <option key={tag}>{tag}</option>)}</select></label><label>Role<select value={runRole} onChange={event => setRunRole(event.target.value)}><option value="">All</option>{[...new Set(catalog?.cases.flatMap(item => item.roles) ?? [])].map(role => <option key={role}>{role}</option>)}</select></label></div></section>}
      {view === 'Workflow' && <WorkflowPanel appId={appId} environment={environment} csrf={csrf} suites={Object.keys(catalog?.suites ?? {})} proposedIds={coverage?.rows.filter(row => row.status === 'proposed' && row.layer === 'ui').map(row => row.id) ?? []} onApproved={reloadCoverageAndCatalog} />}
      {view === 'Coverage' && appId && !coverage && <InitialPlanPanel appId={appId} csrf={csrf} onSaved={reloadCoverageAndCatalog} />}
      {view === 'Overview' && <div className="grid"><section className="panel hero"><div className="eyebrow">REGISTERED TARGET</div><h2>{selectedApp?.name ?? 'No application selected'}</h2><p>{appId ? `Profile: ${appId} · ${environment}` : 'Register an authorized application to begin.'}</p><div className="hero-actions"><button onClick={() => setView('Coverage')}>Review coverage</button><button className="secondary" onClick={() => setView('Runs')}>Open run history</button></div></section><section className="panel metric"><span>Accepted cases</span><strong>{catalog?.cases.length ?? 0}</strong><small>Versioned catalog</small></section><section className="panel metric"><span>Suites</span><strong>{Object.keys(catalog?.suites ?? {}).length}</strong><small>References to canonical tests</small></section><section className="panel metric"><span>Saved runs</span><strong>{history.length}</strong><small>Append-only evidence</small></section><section className="panel wide"><h2>Add an authorized application</h2><p>Create a scoped profile. Planning and executable tests require separate review.</p><form className="form-grid" onSubmit={event => {event.preventDefault(); if (!authorized) {setError('Confirm authorization for the application'); return;} work('Adding application', async () => { const url = new URL(newUrl); return api('/api/app', 'POST', {id: newId, name: newName, environments: {[url.hostname === '127.0.0.1' ? 'local' : 'staging']: {baseURL: url.toString(), apiBaseURL: url.toString(), allowedOrigins: [url.origin], identityProviderOrigins: [], allowDestructiveActions: false}}, browsers: ['chromium'], auth: {strategy: 'none', roles: ['guest']}, criticalFlows: [], maxDiscoveryPages: 10, maxRunMinutes: 20}); }, async () => {await refreshBootstrap(); setAppId(newId);});}}><label>App ID<input value={newId} onChange={event => setNewId(event.target.value)} placeholder="sample-app" required /></label><label>Name<input value={newName} onChange={event => setNewName(event.target.value)} placeholder="Sample App" required /></label><label>Approved base URL<input type="url" value={newUrl} onChange={event => setNewUrl(event.target.value)} placeholder="https://staging.example.test" required /></label><label className="check"><input type="checkbox" checked={authorized} onChange={event => setAuthorized(event.target.checked)} /> I am authorized to test this application</label><button disabled={busy}>Add application</button></form></section></div>}
      {view === 'Discovery' && <section className="panel"><div className="section-head"><div><h2>Observed entry page</h2><p>Only the configured entry page is visited. Linked routes remain candidates.</p></div><button disabled={busy || !appId} onClick={() => work('Discovering scoped page', () => api<Discovery>('/api/discover', 'POST', {appId, environment}), setDiscovery)}>Discover</button></div>{discovery ? <><div className="facts"><div><span>Title</span><strong>{discovery.observed.title}</strong></div><div><span>Pages visited</span><strong>{discovery.scope.pagesVisited} / {discovery.scope.pageBudget}</strong></div><div><span>Blocked requests</span><strong>{discovery.scope.blockedRequests}</strong></div></div><h3>Headings</h3><ul>{discovery.observed.headings.map((item, index) => <li key={index}>{item}</li>)}</ul><h3>In-scope links</h3><ul>{discovery.observed.inScopeLinks.map((item, index) => <li key={index}>{item.text} <code>{item.path}</code></li>)}</ul><p className="hint">{discovery.uncertainty.join(' ')}</p></> : <p className="empty">No saved discovery map for this environment.</p>}</section>}
      {view === 'Coverage' && coverage && <section className="panel"><div className="section-head"><div><h2>Risk-based coverage</h2><p>{coverage?.strategy ?? 'Planning is pending. Use the qa-agent skill to create a grounded plan.'}</p></div></div>{coverage && <><p className="hint">Smoke: {coverage.smokeRationale}</p><div className="table-wrap"><table><thead><tr><th>ID</th><th>Scenario</th><th>Feature</th><th>Role</th><th>Layer</th><th>Risk</th><th>Status</th></tr></thead><tbody>{coverage.rows.map(row => <tr key={row.id}><td><code>{row.id}</code></td><td>{row.scenario}</td><td>{row.feature}</td><td>{row.role}</td><td>{row.layer}</td><td>{row.severity}</td><td><span className={`badge ${row.status}`}>{row.status}</span></td></tr>)}</tbody></table></div></>}</section>}
      {view === 'Library' && <section className="panel"><div className="section-head"><div><h2>Test library</h2><p>Canonical specs with stable IDs and catalog metadata.</p></div><div className="filters"><label>Tag<select value={tagFilter} onChange={event => setTagFilter(event.target.value)}><option value="">All</option>{[...new Set(catalog?.cases.flatMap(item => item.tags) ?? [])].map(tag => <option key={tag}>{tag}</option>)}</select></label><label>Role<select value={roleFilter} onChange={event => setRoleFilter(event.target.value)}><option value="">All</option>{[...new Set(catalog?.cases.flatMap(item => item.roles) ?? [])].map(role => <option key={role}>{role}</option>)}</select></label></div></div><div className="case-list">{cases.map(item => <article className="case" key={item.id}><code>{item.id}</code><div><strong>{item.title}</strong><small>{item.feature} · {item.projects.join(', ')} · {item.roles.join(', ')}</small></div><span className={`badge ${item.priority}`}>{item.priority}</span></article>)}</div></section>}
      {view === 'Suites' && <section className="panel"><div className="section-head"><div><h2>Suite order</h2><p>Drag a case, or use Move up and Move down. Save to persist after restart.</p></div><label>Suite<select value={suite} onChange={event => setSuite(event.target.value)}>{Object.keys(catalog?.suites ?? {}).map(item => <option key={item}>{item}</option>)}</select></label></div><ol className="suite-list">{suiteOrder.map(id => {const item = catalog?.cases.find(entry => entry.id === id); return <li key={id} draggable onDragStart={() => setDragged(id)} onDragOver={event => event.preventDefault()} onDrop={() => drop(id)}><span className="grip" aria-hidden>⋮⋮</span><div><code>{id}</code><strong>{item?.title}</strong></div><button className="small secondary" aria-label={`Move ${id} up`} onClick={() => move(id, -1)}>↑</button><button className="small secondary" aria-label={`Move ${id} down`} onClick={() => move(id, 1)}>↓</button></li>;})}</ol><div className="actions"><button disabled={busy || !suiteOrder.length} onClick={() => work('Saving suite order', () => api('/api/suite', 'POST', {appId, suite, ids: suiteOrder}), () => setCatalog(current => current ? {...current, suites: {...current.suites, [suite]: suiteOrder}} : current))}>Save order</button><button className="secondary" onClick={() => setSuiteOrder(catalog?.suites[suite] ?? [])}>Undo changes</button></div></section>}
      {view === 'Recording' && <div className="grid"><section className="panel wide"><h2>Recording import</h2><p>Raw codegen files stay local and ignored. Only files under this app’s sanitized recording folder can be imported. Import creates an untrusted draft for review.</p><label>Sanitized TypeScript path<input value={importFile} onChange={event => setImportFile(event.target.value)} /></label><div className="actions"><button disabled={busy} onClick={() => work('Importing sanitized recording', () => api('/api/import', 'POST', {appId, environment, file: importFile}), result => setMessage(`Draft created: ${JSON.stringify(result)}`))}>Import draft</button></div></section><section className="panel wide"><h2>Headed codegen</h2><p>Start a local headed recorder, stay within approved origins, close the browser, then sanitize its ignored raw output before import. Requires an interactive desktop.</p><div className="actions"><button disabled={busy} onClick={() => work('Starting headed recorder', () => api('/api/record', 'POST', {appId, environment}), result => setMessage(JSON.stringify(result)))}>Start recorder</button></div><p>Terminal alternative:</p><code className="command">npm run qa -- record --app {appId} --env {environment}</code></section></div>}
      {view === 'Runs' && <div className="grid"><section className="panel wide"><div className="section-head"><div><h2>Run accepted tests</h2><p>Drafts are excluded. Results and artifacts are saved under a new run ID.</p></div></div><div className="run-controls"><label>Suite<select value={suite} onChange={event => setSuite(event.target.value)}><option value="">All accepted</option>{Object.keys(catalog?.suites ?? {}).map(item => <option key={item}>{item}</option>)}</select></label><label>Project<select value={project} onChange={event => setProject(event.target.value)}><option value="">All</option><option value="chromium">Chromium</option><option value="api">API</option></select></label><button disabled={busy || !catalog?.cases.length} onClick={startRun}>Run suite</button><button className="secondary" disabled={!activeRunId} onClick={cancelActiveRun}>Cancel run</button></div></section><section className="panel wide"><div className="section-head"><h2>Run history</h2><button className="secondary" onClick={() => reloadHistory().catch(error => setError(String(error)))}>Refresh</button></div><div className="run-list">{history.map(run => <button className={selectedRun?.runId === run.runId ? 'run selected' : 'run'} key={run.runId} onClick={() => inspectRun(run)}><span className={`status ${run.outcome}`}>{run.outcome}</span><strong>{run.selectedTestIds.length} tests</strong><span>{new Date(run.startedAt).toLocaleString()}</span><code>{run.runId.slice(0, 8)}</code></button>)}</div></section>{selectedRun && <section className="panel wide"><div className="section-head"><div><h2>Run {selectedRun.runId.slice(0, 8)}</h2><p>{selectedRun.environment} · {selectedRun.outcome} · {selectedRun.selectedTestIds.join(', ')}</p></div><button disabled={busy || !selectedRun.failedTestIds.length} onClick={() => work('Rerunning saved failed IDs', () => api<Manifest>('/api/rerun', 'POST', {appId, runId: selectedRun.runId, failed: true}), result => {setSelectedRun(result); reloadHistory().catch(() => {});})}>Rerun failed</button></div><p>Failed IDs: {selectedRun.failedTestIds.join(', ') || 'None'}</p><a href={`/api/artifact?app=${encodeURIComponent(appId)}&run=${selectedRun.runId}&path=report.json`} target="_blank" rel="noreferrer">JSON report</a>{diagnosis?.findings.map(finding => <article className="finding" key={finding.testId}><h3>{finding.testId} · {finding.classification} ({finding.confidence})</h3><p><strong>Expected:</strong> {finding.expected.join('; ')}</p><pre>{finding.actual}</pre><div className="actions">{finding.evidence.map(path => <a key={path} href={`/api/artifact?app=${encodeURIComponent(appId)}&run=${selectedRun.runId}&path=${encodeURIComponent(path)}`} target="_blank" rel="noreferrer">{path.split('\\').at(-1)}</a>)}</div></article>)}</section>}</div>}
      <footer>Local only · Accepted tests run without AI · Review every proposed repair</footer>
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<Dashboard />);
