export class ModeState {
  constructor(env = process.env) { this.mode = env.DEMO_DEFAULT_MODE === 'real' ? 'real' : 'mock'; }
  get() { return this.mode; }
  set(source, available) {
    if (!['mock', 'real'].includes(source)) { const e = new Error('source must be exactly mock or real.'); e.status = 400; throw e; }
    if (source === 'real' && !available) { const e = new Error('Real is not configured. Set GRAPHQL_DOOR_URL and GRAPHQL_AGENT_KEY in the server environment; the key is never sent to the browser.'); e.status = 409; e.code = 'REAL_NOT_CONFIGURED'; throw e; }
    this.mode = source; return this.mode;
  }
}
