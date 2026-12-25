import {useEffect, useState} from 'react';
import './WorkflowPanel.css';

type Step = {kind: 'goto'; path: string} | {kind: 'fill'; name: string; value: string} | {kind: 'click'; role: 'button' | 'link'; name: string} | {kind: 'assertVisible'; role: 'heading' | 'listitem' | 'status'; name: string};
type Draft = {appId: string; environment: string; id: string; title: string; suite: string; tags: string[]; steps: Step[]};
type Preview = {fingerprint: string; source: string; target: string};
type Validation = {fingerprint: string; outcome: 'passed' | 'failed'; report: string};
type Props = {appId: string; environment: string; csrf: string; suites: string[]; proposedIds: string[]; onApproved: () => Promise<void>};
const defaultSteps = (): Step[] => [
  {kind: 'goto', path: '/'},
  {kind: 'fill', name: 'Title', value: 'Synthetic workflow item'},
  {kind: 'click', role: 'button', name: 'Add item'},
  {kind: 'assertVisible', role: 'listitem', name: 'Synthetic workflow item'}
];
const newStep = (kind: Step['kind']): Step => {
  if (kind === 'goto') return {kind, path: '/'};
  if (kind === 'fill') return {kind, name: '', value: ''};
  if (kind === 'click') return {kind, role: 'button', name: ''};
  return {kind, role: 'listitem', name: ''};
};

export function WorkflowPanel({appId, environment, csrf, suites, proposedIds, onApproved}: Props) {
  const [id, setId] = useState(''); const [title, setTitle] = useState(''); const [suite, setSuite] = useState('regression');
  const [tags, setTags] = useState('@regression @feature-tasks'); const [steps, setSteps] = useState<Step[]>(defaultSteps);
  const [recordingDraft, setRecordingDraft] = useState('');
  const [kind, setKind] = useState<Step['kind']>('assertVisible'); const [dragged, setDragged] = useState<number | null>(null);
  const [removed, setRemoved] = useState<{step: Step; index: number} | null>(null);
  const [saved, setSaved] = useState(false); const [preview, setPreview] = useState<Preview | null>(null);
  const [validation, setValidation] = useState<Validation | null>(null); const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false); const [status, setStatus] = useState(''); const [error, setError] = useState('');
  useEffect(() => {setId(proposedIds[0] ?? ''); setTitle(''); setSuite(suites.includes('regression') ? 'regression' : (suites[0] ?? '')); setSteps(defaultSteps()); setSaved(false); setPreview(null); setValidation(null); setReviewed(false);}, [appId, proposedIds.join(','), suites.join(',')]);
  function invalidate() {setSaved(false); setPreview(null); setValidation(null); setReviewed(false); setStatus('Unsaved changes');}
  function changeStep(index: number, step: Step) {setSteps(current => current.map((item, i) => i === index ? step : item)); invalidate();}
  function move(index: number, direction: -1 | 1) {
    const target = index + direction; if (target < 0 || target >= steps.length) return;
    const next = [...steps]; [next[index], next[target]] = [next[target]!, next[index]!]; setSteps(next); invalidate();
  }
  function drop(index: number) {
    if (dragged === null || dragged === index) return;
    const next = [...steps]; const [step] = next.splice(dragged, 1); next.splice(index, 0, step!); setSteps(next); setDragged(null); invalidate();
  }
  async function request<T>(path: string, method: 'GET' | 'POST' = 'GET', data?: unknown): Promise<T> {
    const response = await fetch(path, {method, headers: method === 'POST' ? {'content-type': 'application/json', 'x-qa-csrf': csrf} : {}, body: method === 'POST' ? JSON.stringify(data) : undefined});
    const result = await response.json() as T & {error?: string};
    if (!response.ok) throw new Error(result.error ?? `HTTP ${response.status}`);
    return result;
  }
  async function action(label: string, fn: () => Promise<void>) {
    setBusy(true); setError(''); setStatus(label);
    try {await fn(); setStatus(`${label} complete`);} catch (cause) {setError(cause instanceof Error ? cause.message : String(cause)); setStatus('');}
    finally {setBusy(false);}
  }
  const draft: Draft = {appId, environment, id, title, suite, tags: tags.trim().split(/\s+/).filter(Boolean), steps};
  const query = `app=${encodeURIComponent(appId)}&id=${encodeURIComponent(id)}`;
  return <section className="panel workflow-panel">
    <div className="section-head"><div><h2>Structured workflow draft</h2><p>Choose a proposed UI coverage row. Edit typed steps, review generated TypeScript, validate against the local demo, then approve the exact preview.</p></div></div>
    {!proposedIds.length && <p className="empty">No proposed UI coverage rows for this application.</p>}
    <div className="workflow-fields">
      <label>Coverage ID<select value={id} onChange={event => {setId(event.target.value); invalidate();}}>{proposedIds.map(item => <option key={item}>{item}</option>)}</select></label>
      <label>Test title<input value={title} onChange={event => {setTitle(event.target.value); invalidate();}} /></label>
      <label>Suite<select value={suite} onChange={event => {setSuite(event.target.value); invalidate();}}>{suites.map(item => <option key={item}>{item}</option>)}</select></label>
      <label>Tags, separated by spaces<input value={tags} onChange={event => {setTags(event.target.value); invalidate();}} /></label>
    </div>
    <div className="workflow-fields"><label>Imported recording draft path<input value={recordingDraft} onChange={event => setRecordingDraft(event.target.value)} placeholder="apps/demo-beta/recordings/drafts/example-abc123.spec.ts" /></label></div>
    <div className="actions"><button className="secondary" disabled={busy || !recordingDraft || !id || !title} onClick={() => action('Converting recording', async () => {
      const converted = await request<Draft>('/api/workflow/convert', 'POST', {...draft, draft: recordingDraft, steps: undefined});
      setSteps(converted.steps); setSaved(false); setPreview(null); setValidation(null); setReviewed(false);
    })}>Convert imported recording to steps</button></div>
    <h3>Steps</h3><p>Drag to reorder, or use the Move buttons. Removing a step can be undone until the next removal.</p>
    <ol className="workflow-steps">{steps.map((step, index) => <li key={`${index}-${step.kind}`} draggable onDragStart={() => setDragged(index)} onDragEnd={() => setDragged(null)} onDragOver={event => event.preventDefault()} onDrop={() => drop(index)}>
      <div className="workflow-step-head"><strong>{index + 1}. {step.kind}</strong><div className="actions"><button className="small secondary" aria-label={`Move step ${index + 1} up`} onClick={() => move(index, -1)}>↑</button><button className="small secondary" aria-label={`Move step ${index + 1} down`} onClick={() => move(index, 1)}>↓</button><button className="small secondary" aria-label={`Remove step ${index + 1}`} onClick={() => {setRemoved({step, index}); setSteps(current => current.filter((_, i) => i !== index)); invalidate();}}>Remove</button></div></div>
      {step.kind === 'goto' && <label>Path<input value={step.path} onChange={event => changeStep(index, {...step, path: event.target.value})} /></label>}
      {step.kind === 'fill' && <div className="workflow-fields"><label>Textbox name<input value={step.name} onChange={event => changeStep(index, {...step, name: event.target.value})} /></label><label>Value<input value={step.value} onChange={event => changeStep(index, {...step, value: event.target.value})} /></label></div>}
      {step.kind === 'click' && <div className="workflow-fields"><label>Role<select value={step.role} onChange={event => changeStep(index, {...step, role: event.target.value as 'button' | 'link'})}><option>button</option><option>link</option></select></label><label>Accessible name<input value={step.name} onChange={event => changeStep(index, {...step, name: event.target.value})} /></label></div>}
      {step.kind === 'assertVisible' && <div className="workflow-fields"><label>Role<select value={step.role} onChange={event => changeStep(index, {...step, role: event.target.value as 'heading' | 'listitem' | 'status'})}><option>heading</option><option>listitem</option><option>status</option></select></label><label>Expected text or name<input value={step.name} onChange={event => changeStep(index, {...step, name: event.target.value})} /></label></div>}
    </li>)}</ol>
    <div className="actions"><label>Add step<select value={kind} onChange={event => setKind(event.target.value as Step['kind'])}><option value="goto">Navigate</option><option value="fill">Fill</option><option value="click">Click</option><option value="assertVisible">Assert visible</option></select></label><button className="secondary" onClick={() => {setSteps(current => [...current, newStep(kind)]); invalidate();}}>Add step</button><button className="secondary" disabled={!removed} onClick={() => {if (!removed) return; setSteps(current => {const next = [...current]; next.splice(removed.index, 0, removed.step); return next;}); setRemoved(null); invalidate();}}>Undo removal</button></div>
    <div className="actions workflow-actions"><button disabled={busy || !id || !csrf} onClick={() => action('Saving draft', async () => {await request('/api/workflow', 'POST', draft); setSaved(true);})}>Save draft</button><button disabled={busy || !saved} onClick={() => action('Loading preview', async () => {setPreview(await request<Preview>(`/api/workflow/preview?${query}`)); setValidation(null); setReviewed(false);})}>Preview TypeScript</button><button disabled={busy || !preview || environment !== 'local'} onClick={() => action('Validating draft', async () => {setValidation(await request<Validation>('/api/workflow/validate', 'POST', {appId, id}));})}>Validate draft</button></div>
    {preview && <div className="workflow-preview"><h3>Review generated test</h3><p>Target: <code>{preview.target}</code> · SHA-256: <code>{preview.fingerprint}</code></p><pre>{preview.source}</pre><label className="check"><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} /> I reviewed this exact TypeScript preview</label></div>}
    {validation && <p className="hint" role="status">Validation: {validation.outcome} · report: <code>{validation.report}</code></p>}
    <div className="actions"><button disabled={busy || !reviewed || !preview || validation?.outcome !== 'passed' || validation.fingerprint !== preview.fingerprint} onClick={() => action('Approving workflow', async () => {if (!preview) throw new Error('Preview is required'); await request('/api/workflow/approve', 'POST', {appId, id, fingerprint: preview.fingerprint, approved: true}); await onApproved(); setPreview(null); setValidation(null); setSaved(false); setReviewed(false);})}>Approve to catalog</button></div>
    {status && <p className="alert" role="status">{status}</p>}{error && <p className="alert error" role="alert">{error}</p>}
  </section>;
}
