import { useCallback, useEffect, useRef, useState } from 'react';
import ConsoleViews, { nextConsoleStep } from './agent-run/ConsoleViews.jsx';
import AgentColumn from './agent-run/AgentColumn.jsx';
import EvidenceColumn from './agent-run/EvidenceColumn.jsx';
import { nowOf } from './agent-run/nowLine.js';
import useRevealedHops from './agent-run/useRevealedHops.js';
import { Json } from './components/JsonPane.jsx';
import { applyFontSize } from './top-menu/TopMenu.jsx';
import PolicyEditor from './PolicyEditor.jsx';
import FieldEvidence from './FieldEvidence.jsx';
import RunObservability from './run-observability/RunObservability.jsx';
import ModeModal from './mode-modal/ModeModal.jsx';
import GatewayTrace from './gateway-trace/GatewayTrace.jsx';
const JsonView = Json;

const CATEGORIES = ['Read the booking', 'See a field refused', 'Operation limits', 'Evasion checks'];
const INTRO = { title: 'GraphQL field access', summary: 'PingAir’s agent translates a booking request into GraphQL. See exactly which application-policy decision permits or refuses each field before the backend runs.',
  steps: [{ label: 'Ask or choose a preset', text: 'A preset fills Chat and sends at once. Typed words stay a draft until you press Send.' }, { label: 'The agent plans one operation', text: 'This fixed mapping does not call an LLM. Its full GraphQL query is the next evidence step.' }, { label: 'Three layers narrow field access', text: 'The application, matched rule and key-aware Mock computes every requested field. Rule and key semantics are labelled where unobserved.' }, { label: 'Inspect only this run’s evidence', text: 'Per-field decisions, the exact gateway response and shared Activity and Tokens arrive only after evaluation.' }],
  apis: [{ term: 'Local evaluation', example: 'POST /api/preview', description: 'In Mock, parse and compute field decisions; no upstream or model connection.' }, { term: 'Execute a run', example: 'POST /api/run', description: 'Mock executes only an allowed operation against invented PingAir data; Real posts to the configured door with its bearer.' }, { term: 'Reset', example: 'POST /api/reset', description: 'Restore the starting rules and clear this page’s runs and chat.' }] };
const LIMITS = { maxDepth: 5, maxAliases: 5, maxRootFields: 3, maxDirectives: 5 };
const GRAPH = { nodes: [{ id: 'agent', label: 'PingAir passenger agent', kind: 'agent' }, { id: 'gateway', label: 'Field-access policy', kind: 'gateway' }, { id: 'mcp', label: 'Invented PingAir GraphQL service', kind: 'tool' }], edges: [{ source: 'agent', target: 'gateway' }, { source: 'gateway', target: 'mcp' }] };

export default function App() {
  const [info, setInfo] = useState(null); const [presets, setPresets] = useState([]);
  const [layers, setLayers] = useState(null); const [limits, setLimits] = useState(LIMITS);
  const [mode, setMode] = useState('mock'); const [turns, setTurns] = useState([]); const [run, setRun] = useState(null);
  const [busy, setBusy] = useState(false); const [draft, setDraft] = useState(''); const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState(null); const [runKey, setRunKey] = useState(0); const [theme, setTheme] = useState(() => localStorage.getItem('graphql.theme') || 'auto'); const [fontSize, setFontSize] = useState('M');
  const [editorRevision, setEditorRevision] = useState(0); const [view, setView] = useState('console');
  const controller = useRef(null); const sequence = useRef(0); const dispatching = useRef(false);
  const live = useRevealedHops({ hops: run?.hops || [], runKey, intervalMs: 900, animate: mode === 'mock' });
  const promptBusy = busy || turns.some((turn) => turn.working) || Boolean(run?.hops?.length) && !live.done;
  useEffect(() => { applyFontSize(fontSize); }, [fontSize]);
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('graphql.theme', theme); }, [theme]);
  const load = useCallback(async () => { try { const response = await fetch('/api/setup'); if (!response.ok) throw new Error('The local server did not load the setup.'); const value = await response.json(); setInfo(value); setMode(value.source); setPresets(value.presets); setLayers(value.layers); setLimits(value.limits); } catch (e) { setInfo({ loadError: e.message, real: { available: false, lockedReason: e.message } }); } }, []);
  useEffect(() => { load(); }, [load]);
  const reset = async () => { if (window.confirm && !window.confirm('Reset the lab? Starting rules return and runs and chat are cleared.')) return false;
    controller.current?.abort(); sequence.current += 1; dispatching.current = false; setBusy(false); setRun(null); setRunKey((k) => k + 1); setTurns([]); setHistory([]); setDraft(''); setSelected(null); setMode('mock');
    setEditorRevision((n) => n + 1);
    try { const response = await fetch('/api/reset', { method: 'POST' }); if (!response.ok) throw new Error('Reset failed'); const body = await response.json(); setLayers(body.layers); setLimits(body.limits); setInfo((old) => ({ ...old, resetError: null })); } catch (e) { setInfo((old) => ({ ...old, resetError: e.message })); await load(); }
    return true; };
  const updateLayer = (layer, field, value) => setLayers((old) => ({ ...old, [layer]: { ...old[layer], [field]: value } }));
  const updateLimit = (key, value) => setLimits((old) => ({ ...old, [key]: Number(value) }));
  const selectMode = async (value) => {
    if (promptBusy || dispatching.current) return;
    controller.current?.abort(); sequence.current += 1; dispatching.current = false;
    setBusy(false); setRun(null); setRunKey((k) => k + 1); setTurns([]); setHistory([]); setDraft(''); setSelected(null); setEditorRevision((n) => n + 1);
    try {
      const response = await fetch('/api/mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: value }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'That mode cannot be selected.');
      setMode(body.source); setInfo((old) => ({ ...old, ...body, modeError: null }));
    } catch (error) { setInfo((old) => ({ ...old, modeError: error.message })); }
  };
  const submit = async (text) => {
    if (promptBusy || dispatching.current) return;
    if (!text?.trim()) { setInfo((old) => ({ ...old, inputError: 'Enter a request. Empty input does not start a run.' })); return; }
    const id = ++sequence.current; dispatching.current = true; setBusy(true); setInfo((old) => ({ ...old, inputError: null })); setDraft(''); setHistory((old) => [...old, text]); setRun(null); setSelected(null); setTurns((old) => [...old, { id, you: text, working: true }]);
    controller.current = new AbortController(); const startedAt = new Date().toISOString();
    try {
      const response = await fetch('/api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: text, layers, limits, mode }), signal: controller.current.signal });
      const body = await response.json();
      if (!response.ok && !body.hops?.length) throw new Error(body.message || body.error?.message || `Request failed (${response.status})`);
      if (sequence.current !== id) return;
      const result = { ...body, mode }; setRun({ ...result, hops: body.hops || [], startedAt }); setRunKey(id);
      if (body.hops?.length) setSelected(body.hops[0].n);
      const answer = result.error ? `${result.talk || 'The run did not finish.'} ${result.message || result.error.message}` : result.talk || 'The operation reached the intended backend.';
      await new Promise((resolve) => setTimeout(resolve, 60));
      if (sequence.current === id) setTurns((old) => old.map((turn) => turn.id === id ? { ...turn, working: false, text: answer, outcome: result.allowed ? 'PERMIT' : 'DENY', steps: result.hops || [] } : turn));
    } catch (e) {
      if (sequence.current === id) { setTurns((old) => old.map((turn) => turn.id === id ? { ...turn, working: false, text: `Run failed: ${e.message}`, outcome: 'DENY' } : turn)); setInfo((old) => ({ ...old, inputError: e.message })); setRun({ source: mode, mode, error: { message: e.message }, hops: [], startedAt }); }
    } finally { if (sequence.current === id) { dispatching.current = false; setBusy(false); } }
  };
  const hops = run?.hops || [];
  const decision = run ? { outcome: run.allowed ? 'PERMIT' : 'DENY', text: run.talk || run.message || run.error?.message || 'The run has a recorded outcome.' } : null;
  const step = nextConsoleStep({ hops, live });
  const editor = layers && <><div className={`lab-mode-note lab-mode-note--${mode}`} role="note"><strong>{mode === 'mock' ? 'MOCK · derived from supplied local measurements' : 'REAL · calls the configured door'}</strong><p>{mode === 'mock' ? 'No tenant, gateway, cluster, model, or network is contacted. Deciding layers and unobserved refusals are labelled lab assumptions.' : 'The editor below is not sent as policy in Real: only the generated query reaches the configured door. Your Privilege layers live on that door.'}</p></div><PolicyEditor key={editorRevision} value={layers} limitValues={limits} onChange={updateLayer} onLimitChange={updateLimit} disabled={busy || mode === 'real'} /><FieldEvidence result={run} /><GatewayTrace source={mode} exchanges={run?.trace ? [{ step: 2, title: 'GraphQL policy evaluation', status: run.trace.response?.status ?? null, trace: run.trace }] : []} basisNote={mode === 'mock' ? 'Mock: these three checks were computed by the local policy engine. Layer names and the key layer are the lab’s explanation, not the observed gateway’s breakdown.' : 'Real: the generated request and returned response are recorded. The credential and configured URL are masked; no per-layer product decision is invented.'} /><RunObservability record={run?.observability ? { ...run.observability, runId: run.runId } : null} source={mode} streams={[]} /></>;
  if (!layers) return <main className="lab-loading" id="main"><h1>GraphQL field access</h1><p role={info?.loadError ? 'alert' : 'status'}>{info?.loadError || 'Loading the local policy and invented PingAir booking schema…'}</p></main>;
  const shellBar = { brand: { mark: 'G', name: 'GraphQL field access' }, mode: { value: mode, onChange: selectMode, realAvailable: Boolean(info?.real?.available), realHint: info?.real?.lockedReason || 'Real uses the configured GraphQL door; its agent key stays server-side.' }, onReset: reset, theme: { value: theme, onChange: setTheme }, fontSize: { value: fontSize, onChange: setFontSize }, help: { href: '/docs/talk-track.md', label: 'About this lab and assumptions' }, version: 'v0.1.0' };
  return <>
    <ModeModal mode={info ? mode : null} lines={{ mock: 'MOCK: the fixed agent, three-layer field decisions and PingAir data are simulated locally. Nothing calls a tenant, gateway, model or external backend.', real: 'REAL: only the generated GraphQL operation reaches the configured door. Its bearer stays server-side, and responses are not product-log reads or per-field policy explanations.' }} storageKey="graphql-field-access-mode" />
    <ConsoleViews labId="graphql-field-access" prompts={presets.map((p) => ({ id: p.id, text: p.prompt, category: p.category }))} usedPrompts={history} busy={promptBusy} onAsk={submit} onFill={setDraft} shellBar={shellBar}
      graph={GRAPH} intro={INTRO} run={{ hops, shown: live.shown, live, selected, onSelect: setSelected, runKey, JsonView: Json, mode, decision, evidenceReady: !busy, error: hops.length ? undefined : run?.error?.message }}
      agent={<AgentColumn agent={{ initials: 'PA', name: 'PingAir passenger-service agent', actingFor: 'Amara Okafor (invented)' }} now={busy ? { state: 'working', word: 'Now', text: 'Evaluating one fixed GraphQL request. No model is generating a response.', announce: '' } : nowOf(live)} status={busy ? 'running' : run?.allowed ? 'done' : run ? 'refused' : 'ready'} live={live}
        starter={{ title: 'Ask about an invented PingAir booking', blurb: 'Nine fixed cases exercise allowed roots, nested and dotted denials, a mutation, introspection, root-field limits, a fragment and an alias. Choose one to fill and send; unknown words ask for a preset rather than invent a query.' }}
        turns={turns} composer={{ kind: 'chat', value: draft, onChange: setDraft, onSubmit: () => submit(draft), running: promptBusy, maxLength: 600, placeholder: 'Choose a preset or type a request', history, step: { disabled: !step, onStep: live.stepForward, title: 'Reveal one recorded step; sends nothing' } }} />}
      onViewChange={(nextView) => setView(nextView)}
      layoutProps={{ evidence: <EvidenceColumn JsonView={Json} working={busy || live.playing} onReplay={live.replay} onSkip={live.skip} saveTurns={turns.slice(-1)} hops={live.shown} shown={live.shown} started={Boolean(run)} selected={selected} onSelect={setSelected} runKey={runKey} flowControls={live} decision={live.done ? decision : null} graph={GRAPH} real={mode === 'real'} viewContent={{ flow: <section className="lab-flow-explanation" aria-label="Operation and response"><h3>Recorded GraphQL operation</h3><p>These are the run’s actual request and response, not a guessed workflow. The five shared evidence views present the same recorded hops.</p>{hops.map((hop) => <details key={hop.n} open={selected === hop.n}><summary onClick={() => setSelected(hop.n)}>{hop.n}. {hop.title}</summary><JsonView value={hop} label={`Step ${hop.n}`} /></details>)}</section> }}><FieldEvidence result={run} /></EvidenceColumn> }}
      details={(slot) => <main id="main" className="lab-details"><section className="lab-intro"><p className="kicker">PingAir · local prototype · Tier 1</p><h1>Agent + Evidence: which layer let this field through?</h1><p>Show details moves the same agent here beside five evidence views: Sequence, Movie reel, Topology, Tokens and Flow.</p></section><div className="lab-details__run">{slot}</div></main>} />
    <div className="lab-console-controls"><section className="lab-config card"><details open={view === 'details' ? true : undefined}><summary>Policy layers and field-decision evidence</summary>{editor}</details></section>{(info?.inputError || info?.modeError || info?.resetError) && <p className="lab-error" role="alert">{info.inputError || info.modeError || info.resetError}</p>}</div>
    <nav className="lab-preset-jumps sr-only" aria-label="Prompt categories">{CATEGORIES.map((c) => <span key={c}>{c}</span>)}</nav>
  </>;
}
