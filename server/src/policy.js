import { buildSchema, GraphQLError, Kind, parse, validate } from 'graphql';
import { SCHEMA_SDL } from './booking.js';

export const LAYERS = ['application', 'rule', 'key'];
const layerFreeze = (value = {}) => Object.freeze({ allowedRoot: Object.freeze([...(value.allowedRoot || [])]), denied: Object.freeze([...(value.denied || [])]), blockSchema: value.blockSchema !== false, blockType: value.blockType !== false, blockTypename: Boolean(value.blockTypename) });
const limitsFreeze = (value = {}) => Object.freeze({ maxDepth: value.maxDepth ?? 5, maxAliases: value.maxAliases ?? 5, maxRootFields: value.maxRootFields ?? 3, maxDirectives: value.maxDirectives ?? 5 });
export const STARTING_LAYERS = Object.freeze({ application: layerFreeze({ denied: ['passportNumber', 'email', 'passengers.loyaltyId'], allowedRoot: ['flight', 'myBooking', 'passengers'] }), rule: layerFreeze(), key: layerFreeze() });
export const STARTING_LIMITS = limitsFreeze();
let schema;
export function policySchema() { schema ||= buildSchema(SCHEMA_SDL); return schema; }
export function cloneLayers(layers = STARTING_LAYERS) { return Object.fromEntries(LAYERS.map((name) => [name, layerFreeze(layers[name])])); }
export function cloneLimits(limits = STARTING_LIMITS) { return limitsFreeze(limits); }
export function normalizeLayers(layers) {
  if (!layers || typeof layers !== 'object') throw new TypeError('All three policy layers are required.');
  return Object.fromEntries(LAYERS.map((name) => {
    const layer = layers[name];
    if (!layer || !Array.isArray(layer.allowedRoot) || !Array.isArray(layer.denied)) throw new TypeError(`Policy layer ${name} needs allowedRoot and denied arrays.`);
    for (const field of [...layer.allowedRoot, ...layer.denied]) {
      if (typeof field !== 'string' || !field.length || field.length > 160 || !/^(?:query:|mutation:|subscription:)?[_A-Za-z][_0-9A-Za-z]*(?:\.[_A-Za-z][_0-9A-Za-z]*)*$/.test(field)) throw new TypeError(`Invalid policy field entry in ${name}`);
    }
    for (const bool of ['blockSchema', 'blockType', 'blockTypename']) if (layer[bool] != null && typeof layer[bool] !== 'boolean') throw new TypeError(`${bool} must be boolean.`);
    return [name, layerFreeze(layer)];
  }));
}
const label = (operation) => `${operation}(${operation.name || 'unnamed'})`;
const operationText = (operation) => `${operation.operation}(${operation.name || 'unnamed'})`;
const operationAllow = (list, operation, field) => list.length === 0 || list.some((item) => item === field || item === `${operation}:${field}`);
const denyEntry = (list, name, path) => {
  if (list.includes(name)) return { name };
  if (list.includes(path)) return { path };
  return null;
};
const bad = (code, message, details = {}) => ({ allowed: false, error: { code, message, ...details }, fields: [], operation: { type: 'query', name: null, label: 'query(unnamed)' }, assumptions: [] });

export function evaluatePolicy({ query, layers = STARTING_LAYERS, limits = STARTING_LIMITS } = {}) {
  if (typeof query !== 'string' || !query.trim()) return bad('EMPTY_QUERY', 'Enter a GraphQL query.');
  if (query.length > 30000) return bad('QUERY_TOO_LONG', 'Query exceeds the 30,000 character limit.');
  const normalized = normalizeLayers(layers);
  const normalizedLimits = typeof limits.maxDepth === 'number' || typeof limits.maxAliases === 'number' ? limitsFreeze(limits) : cloneLimits(limits);
  for (const [name, limit] of Object.entries(normalizedLimits)) if (!Number.isSafeInteger(limit) || limit < 0 || limit > 10000) throw new TypeError(`Invalid limit ${name}. Zero disables the limit.`);
  let document;
  try { document = parse(query, { maxTokens: 5000 }); } catch (error) { return bad('SYNTAX_ERROR', error.message); }
  const operations = document.definitions.filter((node) => node.kind === Kind.OPERATION_DEFINITION);
  if (operations.length !== 1) return bad('ONE_OPERATION', 'Send exactly one operation in this lab.');
  const operation = operations[0];
  const type = operation.operation;
  const name = operation.name?.value || null;
  const operationInfo = { type, name, label: operationText({ operation: type, name }) };
  const schemaErrors = validate(policySchema(), document);
  if (schemaErrors.length) return bad('SCHEMA_ERROR', schemaErrors.map((e) => e.message).join(' '), { operation: operationInfo });
  const fragments = new Map(document.definitions.filter((node) => node.kind === Kind.FRAGMENT_DEFINITION).map((node) => [node.name.value, node.selectionSet]));
  const fields = [];
  const refusals = [];
  let aliasCount = 0;
  const rootResponseKeys = new Set();
  let directiveCount = operation.directives?.length || 0;
  let maxDepthFound = 0;
  const seen = new Set();
  const assumptions = ['Deciding-layer names are a lab view: the observed gateway only returns its GraphQL message.', 'Bare-name deny case sensitivity is not observed; the lab assumes case-sensitive matching.'];
  if (normalized.rule.allowedRoot.length || normalized.rule.denied.length) assumptions.push('Access-policy-rule wording was not observed. The lab shows equivalent application-policy wording and its measured narrowing composition.');
  if (normalized.key.allowedRoot.length || normalized.key.denied.length) assumptions.push('Agent key field rules and refusal wording were not observed; this third narrowing layer is a lab assumption.');
  const layeredField = ({ name: fieldName, path, responsePath, depth, alias }) => {
    const f = { path, name: fieldName, alias, responsePath, depth, operation: type };
    for (const layer of LAYERS) {
      const rules = normalized[layer];
      if ((fieldName === '__schema' && rules.blockSchema) || (fieldName === '__type' && rules.blockType) || (fieldName === '__typename' && rules.blockTypename)) {
        fields.push({ ...f, allowed: false, layer, message: `introspection of ${fieldName} is not allowed` });
        refusals.push(fields.at(-1));
        return;
      }
      if (depth === 1 && !operationAllow(rules.allowedRoot, type, fieldName)) {
        fields.push({ ...f, allowed: false, layer, message: `field "${fieldName}" is not allowed on ${type} (operation "${operationInfo.label}")` });
        refusals.push(fields.at(-1));
        return;
      }
      const denied = denyEntry(rules.denied, fieldName, path);
      if (denied) {
        fields.push({ ...f, allowed: false, layer, message: denied.name ? `field "${fieldName}" is denied` : `field path "${path}" is denied` });
        refusals.push(fields.at(-1));
        return;
      }
    }
    fields.push({ ...f, allowed: true, layer: 'application', message: 'Allowed by all three layers' });
  };
  const walk = (selectionSet, path = '', responsePath = '', depth = 0, activeFragments = new Set()) => {
    for (const node of selectionSet.selections) {
      if (node.kind === Kind.FIELD) {
        const fieldName = node.name.value;
        const alias = node.alias?.value || null;
        const key = `${path ? `${path}.` : ''}${fieldName}`;
        const responseKey = `${responsePath ? `${responsePath}.` : ''}${alias || fieldName}`;
        const fieldDepth = depth + 1;
        maxDepthFound = Math.max(maxDepthFound, fieldDepth);
        if (fieldDepth === 1) rootResponseKeys.add(node.alias?.value || node.name.value);
        directiveCount += node.directives?.length || 0;
        if (alias) aliasCount += 1;
        layeredField({ name: fieldName, path: key, responsePath: responseKey, depth: fieldDepth, alias });
        if (node.selectionSet) {
          // Build an error envelope later if any earlier refusal made execution impossible.
          if (depth >= 64) {
            const cycleError = new GraphQLError('The fragment or field nesting is cyclic or exceeds the parser safety limit.');
            return cycleError;
          }
          const nested = walk(node.selectionSet, key, responseKey, fieldDepth, activeFragments);
          if (nested) return nested;
        }
      } else if (node.kind === Kind.INLINE_FRAGMENT) {
        directiveCount += node.directives?.length || 0;
        const nested = walk(node.selectionSet, path, responsePath, depth, activeFragments);
        if (nested) return nested;
      } else if (node.kind === Kind.FRAGMENT_SPREAD) {
        directiveCount += node.directives?.length || 0;
        const fragmentName = node.name.value;
        if (activeFragments.has(fragmentName)) return new GraphQLError(`Fragment cycle ${fragmentName} cannot be evaluated.`);
        const fragment = fragments.get(fragmentName);
        if (!fragment) {
          // GraphQL validate should catch this; fail closed if the parser produces an unsupported definition.
          return new GraphQLError(`Unknown fragment ${fragmentName}.`);
        }
        const nested = walk(fragment, path, responsePath, depth, new Set([...activeFragments, fragmentName]));
        if (nested) return nested;
      }
    }
    return null;
  };
  const cancelled = walk(operation.selectionSet);
  if (cancelled) return bad('GRAPH_ERROR', cancelled.message, { operation: operationInfo });
  for (const [name, max, found, unit] of [
    ['maxRootFields', normalizedLimits.maxRootFields, rootResponseKeys.size, 'root fields'],
    ['maxDepth', normalizedLimits.maxDepth, maxDepthFound, 'depth'],
    ['maxAliases', normalizedLimits.maxAliases, aliasCount, 'aliases'],
    ['maxDirectives', normalizedLimits.maxDirectives, directiveCount, 'directives'],
  ]) {
    if (max > 0 && found > max) {
      // Only root-field wording has been observed; the lab identifies all other limit wording as assumptions.
      const message = `operation "${operationInfo.label}" exceeds maximum ${unit} ${max} (found ${found})`;
      assumptions.push(`The ${unit} limit message was not observed. This is a lab assumption using the measured root-limit shape; the check computes ${name}.`);
      const field = { path: null, name: null, alias: null, responsePath: null, depth: maxDepthFound, operation: type, allowed: false, layer: 'application', message };
      refusals.push(field);
      return { allowed: false, message, refusal: field, error: { code: 'POLICY_REFUSED', message }, fields, operation: operationInfo, layers: normalized, limits: normalizedLimits, assumptions, limit: name };
    }
  }
  return { allowed: refusals.length === 0, message: refusals[0]?.message || null, refusal: refusals[0] || null, error: refusals.length ? { code: 'POLICY_REFUSED', message: refusals[0].message } : null, fields, operation: operationInfo, layers: normalized, limits: normalizedLimits, assumptions };
}
