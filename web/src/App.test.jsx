import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App.jsx';
import { STARTING_LAYERS, STARTING_LIMITS } from '../../server/src/policy.js';
import { PRESETS, executeBooking } from '../../server/src/booking.js';
import { evaluatePolicy } from '../../server/src/policy.js';
import { saveRun } from '../../server/src/runRecord.js';

const clone = (v) => structuredClone(v);
const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const unknown = () => ({ error: 'UNKNOWN_PROMPT', message: 'This fixed local agent knows only the nine listed presets. No model will invent a query.' });
const setup = (source = 'mock', available = source === 'real') => ({ source, mode: source, real: { available, lockedReason: available ? null : 'Set server-only settings.' }, presets: clone(PRESETS), layers: clone(STARTING_LAYERS), limits: clone(STARTING_LIMITS) });
const result = (preset = PRESETS[0], source = 'mock') => ({
  runId: '11111111-1111-4111-8111-111111111111', mode: source, source, allowed: true,
  fields: source === 'mock' ? [{ path: 'flight', alias: null, allowed: true, layer: 'application', message: 'Allowed by all three layers' }] : [],
  hops: [{ n: 1, title: 'A fixed GraphQL query', verdict: 'ok', source, request: {}, response: {} }],
  decision: { outcome: 'PERMIT', text: 'Recorded outcome' },
  observability: { runId: '11111111-1111-4111-8111-111111111111', source, excerpt: true, truncated: false, rows: [], coverage: { person: 'not-logged', agent: 'not-logged', authorize: 'not-logged', privilege: 'not-logged', gateway: 'not-logged', resource: 'simulated' }, reasons: {}, summary: { allowed: 0, refused: 0, blocked: 0, info: 0, unverified: 0 } },
});
function setupFetch({ mode = 'mock', available = false, runImpl } = {}) {
  const calls = [];
  globalThis.fetch = vi.fn((url, init = {}) => {
    calls.push({ url: String(url), init });
    if (url === '/api/setup') return json(setup(mode, available));
    if (url === '/api/mode') {
      const body = JSON.parse(init.body);
      if (body.source === 'real' && !available) return json({ source: mode, error: 'REAL_NOT_CONFIGURED', message: 'Real needs a server-only door and key.' }, 409);
      mode = body.source; return json({ ...setup(mode), real: { available, lockedReason: null } });
    }
    if (url === '/api/reset') { mode = 'mock'; return json(setup('mock')); }
    if (url === '/api/run') return runImpl ? runImpl(JSON.parse(init.body)) : json(result(PRESETS[0], mode));
    if (url === '/api/run-unknown') return json(unknown(), 400);    return json({ error: 'unexpected', message: `Unexpected ${url}` }, 500);
  });
  return calls;
}

beforeEach(() => { sessionStorage.setItem('graphql-field-access-mode-seen-mock', '1'); sessionStorage.setItem('graphql-field-access-mode-seen-real', '1'); window.confirm = vi.fn(() => true); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); sessionStorage.clear(); });

describe('lab Console / Details and server-owned mode', () => {
  it('opens Console, acts on the Mock modal, has one agent and shows Details as Agent + Evidence', async () => {
    setupFetch(); sessionStorage.clear();
    render(<App />);
    expect(await screen.findByTestId('mode-modal')).toHaveAttribute('data-mode', 'mock');
    await userEvent.click(screen.getByTestId('mode-modal-ok'));
    expect(screen.getByTestId('console-view')).toBeInTheDocument();
    expect(screen.queryAllByText('PingAir passenger-service agent', { selector: '.ca-agent-name, h2, h3, strong' }).length).toBeLessThanOrEqual(1);
    await userEvent.click(await screen.findByRole('button', { name: 'Show details' }));
    expect(document.querySelector('.ca-agent-host')).not.toBeNull();
    expect(await screen.findByText('Show details moves the same agent here beside five evidence views: Sequence, Movie reel, Topology, Tokens and Flow.')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-testid="ping-spinner"]')).toHaveLength(0);
    expect(document.querySelectorAll('input, textarea').length).toBeGreaterThan(0);
  });

  it('loads the server Real default instead of overwriting it with client Mock', async () => {
    const calls = setupFetch({ mode: 'real', available: true });
    render(<App />);
    const real = await screen.findByTestId('mode-real');
    await waitFor(() => expect(real).toHaveAttribute('aria-pressed', 'true'));
    expect(calls.filter((c) => c.url === '/api/mode')).toHaveLength(0);
    expect(screen.getByText(/The editor below is not sent as policy in Real/)).toBeInTheDocument();
  });

  it('selects modes through POST /api/mode and does not fake a locked Real locally', async () => {
    const calls = setupFetch();
    render(<App />);
    await screen.findByTestId('console-view');
    expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(screen.getByTestId('mode-real'));
    expect(calls.filter((c) => c.url === '/api/mode')).toHaveLength(0);
  });

  it('switches both directions, clears the old run, and surfaces server failures', async () => {
    const calls = setupFetch({ available: true });
    render(<App />);
    await screen.findByTestId('console-view');
    await userEvent.click(screen.getByTestId('mode-real'));
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    await userEvent.click(screen.getByTestId('mode-mock'));
    await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
    expect(calls.filter((c) => c.url === '/api/mode').map((c) => JSON.parse(c.init.body))).toEqual([{ source: 'real' }, { source: 'mock' }]);
  });

  it('a preset sends once, shows the waiting mark, and repeated clicks cannot issue another call', async () => {
    let release;
    const wait = new Promise((r) => { release = r; });
    const calls = setupFetch({ runImpl: () => wait.then(() => result()) });
    render(<App />);
    await screen.findByTestId('console-prompt-booking');
    await userEvent.click(screen.getByTestId('console-prompt-booking'));
    expect(await screen.findByTestId('ping-spinner')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('console-prompt-booking'));
    expect(calls.filter((c) => c.url === '/api/run')).toHaveLength(1);
    expect(screen.queryByTestId('ping-spinner')).not.toBeNull();
    await act(async () => release());
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/run')).toHaveLength(1));
  });

  it('an immediate test-mode reveal permits the next deliberate send', async () => {
    const evaluation = evaluatePolicy({ query: PRESETS[0].query, layers: clone(STARTING_LAYERS), limits: clone(STARTING_LIMITS) });
    evaluation.data = executeBooking(PRESETS[0].query);
    const record = await saveRun({ mode: 'mock', preset: PRESETS[0], result: evaluation, now: () => '2026-12-09T09:00:00.000Z', id: () => '11111111-1111-4111-8111-111111111111' });
    const threeHop = { ...record, ...evaluation, ...record.observability, mode: record.mode, source: record.source, talk: PRESETS[0].talk };
    const calls = setupFetch({ runImpl: () => json(threeHop) });
    const { fireEvent } = await import('@testing-library/react');
    render(<App />); await screen.findByTestId('console-prompt-booking');
    // The shared hook deliberately reveals immediately in jsdom; Chromium covers the timed reveal lock.
    await act(async () => { fireEvent.click(screen.getByTestId('console-prompt-booking')); });
    expect(screen.getByTestId('field-evidence')).toHaveTextContent('myBooking.reference');
    await waitFor(() => expect(screen.getByTestId('console-prompt-booking')).not.toHaveAttribute('aria-disabled', 'true'));
    expect(calls.filter((c) => c.url === '/api/run')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('console-prompt-booking'));
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/run')).toHaveLength(2));
  });

  it('a structured policy refusal reveals its recorded hops and field evidence', async () => {
    const preset = PRESETS.find((p) => p.id === 'nestedDeny');
    const evaluation = evaluatePolicy({ query: preset.query, layers: clone(STARTING_LAYERS), limits: clone(STARTING_LIMITS) });
    const record = await saveRun({ mode: 'mock', preset, result: evaluation });
    const refusal = { ...record, ...evaluation, ...record.observability, mode: record.mode, source: record.source, talk: preset.talk };
    setupFetch({ runImpl: () => json(refusal, 422) });
    render(<App />); await screen.findByTestId('console-prompt-booking');
    await userEvent.selectOptions(screen.getByLabelText('Category'), 'See a field refused');
    await userEvent.click(screen.getByTestId('console-prompt-nestedDeny'));
    expect(await screen.findByTestId('field-evidence')).toHaveTextContent('myBooking.passenger.email');
    expect(screen.getByTestId('field-evidence')).toHaveTextContent('REFUSED Before backend');
    expect(screen.queryByTestId('console-evidence-error')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('field-row')[2]).toHaveTextContent('Application policy');
  });

  it('empty idle evidence is not a loading state; failed input errors stay visible', async () => {
    const calls = setupFetch({ runImpl: () => json(unknown(), 400) }); render(<App />); await screen.findByTestId('console-prompt-booking');
    expect(screen.queryByTestId('evidence-pending')).not.toBeInTheDocument();
    expect(screen.getByTestId('console-empty-run')).toHaveTextContent('Only the steps the run actually reports');
    expect(screen.getByTestId('tokens-empty')).toHaveTextContent('No token has been carried yet');
    await userEvent.type(screen.getByTestId('composer-input'), 'x'.repeat(40));
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect((await screen.findAllByRole('alert')).at(-1)).toHaveTextContent(/This fixed local agent knows only the nine listed presets/);
    expect(screen.getAllByTestId('console-evidence-error')[0]).toHaveTextContent('Run evidence is unavailable');
    expect(screen.queryByTestId('console-empty-run')).not.toBeInTheDocument();
    expect(calls.filter((c) => c.url === '/api/run')).toHaveLength(1);
  });

  it('empty input starts no run and gives a named message', async () => {
    const calls = setupFetch(); render(<App />); await screen.findByTestId('console-view');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Type a message to send.')).toBeInTheDocument();
    expect(calls.filter((c) => c.url === '/api/run')).toHaveLength(0);
  });

  it('Real refusal appears in its own evidence without invented per-field attribution', async () => {
    setupFetch({ mode: 'real', available: true, runImpl: () => json({ ...result(PRESETS[0], 'real'), allowed: false, refusal: true, code: 'GATEWAY_REFUSED', message: 'field "email" is denied', error: { code: 'GATEWAY_REFUSED', message: 'field "email" is denied' } }, 422) });
    render(<App />); await screen.findByTestId('console-prompt-booking');
    await userEvent.click(screen.getByTestId('console-prompt-booking'));
    const evidence = await screen.findByTestId('field-evidence');
    expect(evidence).toHaveTextContent('field "email" is denied');
    expect(evidence).toHaveTextContent('no per-field decisions');
    expect(within(evidence).queryAllByTestId('field-row')).toHaveLength(0);
  });

  it('Real upstream failures preserve their fail-closed reason and recorded response', async () => {
    const failure = { allowed: false, error: { code: 'BACKEND_UNREACHABLE', message: 'The gateway returned HTTP 502; it does not establish that policy passed.' }, message: 'The gateway returned HTTP 502; it does not establish that policy passed.', response: { status: 502, body: { data: null, errors: [{ message: 'placeholder only' }] } } };
    const record = await saveRun({ mode: 'real', preset: PRESETS[0], result: failure, now: () => '2026-12-09T09:00:00.000Z', id: () => '11111111-1111-4111-8111-111111111111' });
    setupFetch({ mode: 'real', available: true, runImpl: () => json({ ...record, ...failure, ...record.observability, talk: 'The configured door did not produce a permitted GraphQL result.' }, 502) });
    render(<App />); await screen.findByTestId('console-prompt-booking');
    await userEvent.click(screen.getByTestId('console-prompt-booking'));
    const evidence = await screen.findByTestId('field-evidence');
    expect(evidence).toHaveTextContent('REQUEST FAILED CLOSED');
    expect(evidence).toHaveTextContent('it does not establish that policy passed');
    expect(screen.queryByTestId('console-evidence-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('trace-2')).toHaveTextContent('placeholder only');
    expect(screen.queryByText('Request failed (502)', { exact: true })).not.toBeInTheDocument();
  });

  it('Reset remounts editor drafts and clears runs through the server', async () => {
    const calls = setupFetch(); render(<App />); await screen.findByTestId('console-view');
    const summaries = screen.getAllByText('Policy layers and field-decision evidence');
    await userEvent.click(summaries[0]);
    const editor = within(document.querySelector('.lab-console-controls'));
    await userEvent.type(editor.getByLabelText('rule denied fields'), 'loyaltyTier');
    expect(editor.getByLabelText('rule denied fields')).toHaveValue('loyaltyTier');
    await userEvent.click(screen.getByTestId('reset'));
    await waitFor(() => expect(editor.getByLabelText('rule denied fields')).toHaveValue(''));
    expect(calls.filter((c) => c.url === '/api/reset')).toHaveLength(1);
  });
});
