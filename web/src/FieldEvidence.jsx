export default function FieldEvidence({ result }) {
  if (!result) return <section className="lab-fields lab-card"><h2>Field decisions · lab view</h2><p>No query has been evaluated yet. Select a preset: it sends immediately, then only this run’s computed fields appear here.</p></section>;
  if (result.mode === 'real' || result.source === 'real') return <section className="lab-fields lab-card" data-testid="field-evidence">
    <p className="kicker">Response from the configured door</p><h2>Gateway result · no per-layer attribution</h2>
    <span className={`lab-outcome lab-outcome--${result.allowed ? 'allowed' : 'blocked'}`}>{result.allowed ? (result.backendUnreachable ? 'POLICY PASS REPORTED · BACKEND UNREACHABLE' : 'GRAPHQL RESPONSE RECEIVED') : result.refusal ? 'GATEWAY REFUSAL' : 'REQUEST FAILED CLOSED'}</span>
    <p role="status">{result.message || result.error?.message}</p>
    <p>The gateway response does not name deciding layers. This Real run therefore reports no per-field decisions; the editable Mock layers were not sent as policy.</p>
    {result.refusal && <div className="lab-refusal lab-refusal--real" role="status"><strong>Gateway response, quoted exactly</strong><pre>{result.message}</pre></div>}
  </section>;
  return <section className="lab-fields lab-card" data-testid="field-evidence"><div className="lab-section-title"><div><p className="kicker">Computed from this run</p><h2>Field decisions · lab view</h2></div><span className={`lab-outcome lab-outcome--${result.allowed ? 'allowed' : 'blocked'}`}>{result.allowed ? 'ALLOWED TO BACKEND' : 'REFUSED Before backend'}</span></div>
    <p>The observed gateway does not name its deciding layer. These layer names, and the statements marked lab assumption below, are this prototype’s explanation, not gateway output.</p>
    {!result.fields?.length && <p role="alert">{result.error?.message || result.message || 'The query could not be evaluated.'}</p>}
    {!!result.fields?.length && <div className="lab-fields__scroll"><table><caption className="sr-only">Requested fields, their computed decisions, and the deciding layer</caption><thead><tr><th>Schema field path</th><th>Response name (alias)</th><th>Decision</th><th>Layer · lab view</th><th>Message</th></tr></thead><tbody>{result.fields.map((f, i) => <tr key={`${f.path}:${i}`} data-testid="field-row"><th scope="row"><code>{f.path}</code></th><td>{f.alias || '—'}</td><td><strong className={f.allowed ? 'ok' : 'bad'}>{f.allowed ? 'Allowed' : 'Blocked'}</strong></td><td>{f.layer === 'rule' ? 'Matched rule' : f.layer === 'key' ? 'Agent key · lab assumption' : f.layer === 'application' ? 'Application policy' : 'Limit · application'}</td><td><code>{f.message}</code></td></tr>)}</tbody></table></div>}
    {result.refusal && <div className="lab-refusal" role="status"><strong>Measured-style Mock refusal</strong><pre>{result.message || result.error?.message}</pre></div>}
    <p className="lab-fragment">All fields are evaluated for teaching. Any blocked checked field refuses the operation; none of its invented response data is executed.</p>
    {!!result.assumptions?.length && <details><summary>Lab assumptions and evidence limits</summary><ul>{result.assumptions.map((text) => <li key={text}>{text}</li>)}</ul></details>}
  </section>;
}
