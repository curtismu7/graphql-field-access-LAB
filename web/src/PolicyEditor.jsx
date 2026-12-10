import { useState } from 'react';
const LAYER_TITLES = { application: '1. Application policy', rule: '2. Matched access-policy rule', key: '3. Agent key' };
export default function PolicyEditor({ value, onChange, limitValues, onLimitChange, disabled }) {
  const [drafts, setDrafts] = useState({});
  const [errors, setErrors] = useState({});
  const update = (layer, field, text) => {
    const items = text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    const valid = items.every((v) => /^(?:query:|mutation:|subscription:)?[_A-Za-z][_0-9A-Za-z]*(?:\.[_A-Za-z][_0-9A-Za-z]*)*$/.test(v));
    setErrors((old) => ({ ...old, [`${layer}.${field}`]: valid ? null : 'Use schema-exact field names, dotted paths or query:field. Empty lines are ignored.' }));
    if (valid) onChange(layer, field, items);
    setDrafts((old) => ({ ...old, [`${layer}.${field}`]: text }));
  };
  const shown = (layer, field) => drafts[`${layer}.${field}`] ?? value[layer][field].join('\n');
  const change = (layer, field, text) => update(layer, field, text);
  return <section className="lab-policies" aria-label="Editable policy layers">
    <div className="lab-section-title"><div><p className="kicker">Experiment</p><h2>Edit the three layers</h2></div><p>Changes apply to the next run. Names are case-sensitive. Empty root lists allow all roots not already refused.</p></div>
    <div className="lab-policies__grid">{Object.keys(LAYER_TITLES).map((layer) => <fieldset className="lab-layer" key={layer} disabled={disabled} data-testid={`policy-${layer}`}>
      <legend>{LAYER_TITLES[layer]}</legend>
      {layer === 'rule' && <p className="lab-layer__note">Measured: a matched rule narrows the application and never widens it. Refusal wording unobserved.</p>}
      {layer === 'key' && <p className="lab-layer__note"><strong>Lab assumption:</strong> the key layer's own field rules and narrowing behavior have not been observed.</p>}
      <label>Allowed root fields<textarea rows="3" value={shown(layer, 'allowedRoot')} aria-label={`${layer} allowed root fields`} aria-invalid={Boolean(errors[`${layer}.allowedRoot`])} onChange={(e) => change(layer, 'allowedRoot', e.target.value)} /></label>
      {errors[`${layer}.allowedRoot`] && <p role="alert" className="lab-error">{errors[`${layer}.allowedRoot`]}</p>}
      <label>Denied fields or paths<textarea rows="3" value={shown(layer, 'denied')} aria-label={`${layer} denied fields`} aria-invalid={Boolean(errors[`${layer}.denied`])} onChange={(e) => change(layer, 'denied', e.target.value)} /></label>
      {errors[`${layer}.denied`] && <p role="alert" className="lab-error">{errors[`${layer}.denied`]}</p>}
      <label className="lab-check"><input type="checkbox" checked={value[layer].blockSchema} onChange={(e) => onChange(layer, 'blockSchema', e.target.checked)} />Block __schema</label>
      <label className="lab-check"><input type="checkbox" checked={value[layer].blockType} onChange={(e) => onChange(layer, 'blockType', e.target.checked)} />Block __type</label>
      <label className="lab-check"><input type="checkbox" checked={value[layer].blockTypename} onChange={(e) => onChange(layer, 'blockTypename', e.target.checked)} />Block __typename</label>
    </fieldset>)}</div>
    <fieldset className="lab-limits" disabled={disabled}><legend>Application limits <span className="ev-muted">(0 = off; only root-field wording measured)</span></legend>
      {[['maxRootFields', 'Max roots'], ['maxDepth', 'Max depth'], ['maxAliases', 'Max aliases'], ['maxDirectives', 'Max directives']].map(([key, label]) => <label key={key}>{label}<input aria-label={label} type="number" min="0" max="50" value={limitValues[key]} onChange={(e) => onLimitChange(key, e.target.value)} /></label>)}
    </fieldset>
  </section>;
}
