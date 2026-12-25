import {useState} from 'react';

type Props = {appId: string; csrf: string; onSaved: () => Promise<void>};
export function InitialPlanPanel({appId, csrf, onSaved}: Props) {
  const [requirementId, setRequirementId] = useState(''); const [requirementText, setRequirementText] = useState('');
  const [caseId, setCaseId] = useState(''); const [feature, setFeature] = useState('');
  const [scenario, setScenario] = useState(''); const [risk, setRisk] = useState('');
  const [expected, setExpected] = useState(''); const [steps, setSteps] = useState('Open the application\nSubmit synthetic data');
  const [strategy, setStrategy] = useState(''); const [smokeRationale, setSmokeRationale] = useState('');
  const [severity, setSeverity] = useState<'critical' | 'high' | 'medium' | 'low'>('high');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const input = {appId, requirementId, requirementText, plan: {appId, strategy, smokeRationale, rows: [{id: caseId, feature, requirement: requirementId, role: 'guest', risk, severity, layer: 'ui', scenario, preconditions: ['Approved local test environment is available'], steps: steps.split('\n').map(item => item.trim()).filter(Boolean), expected: [expected], data: 'Synthetic test data', status: 'proposed', provenance: 'requirements/approved.md'}]}};
      const response = await fetch('/api/plan', {method: 'POST', headers: {'content-type': 'application/json', 'x-qa-csrf': csrf}, body: JSON.stringify(input)});
      const result = await response.json() as {error?: string};
      if (!response.ok) throw new Error(result.error ?? `HTTP ${response.status}`);
      await onSaved();
    } catch (cause) {setError(cause instanceof Error ? cause.message : String(cause));}
    finally {setBusy(false);}
  }
  return <section className="panel"><div className="section-head"><div><h2>Initial coverage plan</h2><p>Enter an approved requirement and one proposed UI case. The expected result must come from the requirement. This creates a draft coverage row and empty smoke and regression suites.</p></div></div>
    <form className="form-grid" onSubmit={submit}>
      <label>Requirement ID<input value={requirementId} onChange={event => setRequirementId(event.target.value)} placeholder="GAMMA-REQ-1" required /></label>
      <label>Approved requirement<textarea value={requirementText} onChange={event => setRequirementText(event.target.value)} required /></label>
      <label>Case ID<input value={caseId} onChange={event => setCaseId(event.target.value)} placeholder="GAMMA-UI-001" required /></label>
      <label>Feature<input value={feature} onChange={event => setFeature(event.target.value)} placeholder="journal entries" required /></label>
      <label>Scenario<input value={scenario} onChange={event => setScenario(event.target.value)} required /></label>
      <label>Risk<input value={risk} onChange={event => setRisk(event.target.value)} required /></label>
      <label>Severity<select value={severity} onChange={event => setSeverity(event.target.value as typeof severity)}><option>critical</option><option>high</option><option>medium</option><option>low</option></select></label>
      <label>Steps, one per line<textarea value={steps} onChange={event => setSteps(event.target.value)} required /></label>
      <label>Expected result<input value={expected} onChange={event => setExpected(event.target.value)} required /></label>
      <label>Strategy<input value={strategy} onChange={event => setStrategy(event.target.value)} required /></label>
      <label>Smoke rationale<input value={smokeRationale} onChange={event => setSmokeRationale(event.target.value)} required /></label>
      <button disabled={busy || !csrf}>Save initial plan</button>
    </form>{error && <p className="alert error" role="alert">{error}</p>}
  </section>;
}
