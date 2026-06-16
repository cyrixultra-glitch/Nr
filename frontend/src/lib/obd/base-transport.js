/**
 * Base class for all OBD-II transport implementations.
 *
 * IMPORTANT: this file must NOT import any concrete transport (web/native).
 * It sits at the bottom of the dependency graph so subclasses can safely
 * import from it without creating a cycle.
 */
export class BaseTransport {
  constructor() {
    this.name = null;
    this.connected = false;
    this._dataHandlers = [];
    this._log = null;
    this.kind = "base";
  }
  setLogger(fn) { this._log = fn; }
  trace(level, msg) {
    this._log?.({ t: new Date().toLocaleTimeString(), level, msg });
    if (level === "error") console.error("[OBD]", msg);
    else console.debug("[OBD]", msg);
  }
  onData(fn) { this._dataHandlers.push(fn); }
  _emit(text) { for (const fn of this._dataHandlers) fn(text); }

  // Subclasses override
  async isAvailable() { return true; }
  async connect() { throw new Error("connect() not implemented"); }
  // eslint-disable-next-line no-unused-vars
  async write(_text) { throw new Error("write() not implemented"); }
  async disconnect() { this.connected = false; }
}
