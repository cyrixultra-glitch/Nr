/**
 * ELM327 protocol client — transport-agnostic.
 *
 * Accepts any transport implementing { connect, write, disconnect, onData, name }.
 * Handles the chip init sequence + Mode 01 PID reads + Mode 03/04 DTC scan/clear.
 */
const READ_TIMEOUT_MS = 2500;
const POST_RESET_DELAY_MS = 700;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ELM327Client {
  constructor(transport) {
    this.transport = transport;
    this._buffer = "";
    this._waiting = null;
    this.connected = false;
    this.adapter = null;
    this.log = [];
    this._onLog = null;
  }

  setLogger(fn) {
    this._onLog = fn;
    this.transport?.setLogger?.((entry) => {
      this.log.push(entry);
      this._onLog?.(entry);
    });
  }

  _trace(level, msg) {
    const entry = { t: new Date().toLocaleTimeString(), level, msg };
    this.log.push(entry);
    this._onLog?.(entry);
  }

  async connect(opts = {}) {
    this.transport.onData((text) => this._onIncoming(text));
    const info = await this.transport.connect(opts);
    this.connected = true;
    this.adapter = info?.name || this.transport.name || "ELM327";
    this._trace("info", `Transport open (${this.transport.kind}). Initialising ELM327…`);
    await this._init();
    this._trace("info", "ELM327 ready.");
    return { name: this.adapter };
  }

  _onIncoming(chunk) {
    this._buffer += chunk;
    if (this._buffer.includes(">") && this._waiting) {
      const data = this._buffer.replace(/[\r\n>]/g, " ").trim();
      this._buffer = "";
      const w = this._waiting;
      this._waiting = null;
      clearTimeout(w.timer);
      w.resolve(data);
    }
  }

  async _send(cmd) {
    if (!this.connected) throw new Error("Not connected");
    // Serialize — ELM327 is a half-duplex serial device. If two callers
    // hit _send concurrently they'd both write commands AND overwrite
    // _waiting, so only one would ever resolve (the others timeout) and
    // the ELM would receive garbled concatenated commands. This queue
    // forces strict request-response order.
    const prev = this._txQueue || Promise.resolve();
    let release;
    this._txQueue = new Promise((r) => { release = r; });
    await prev;
    try {
      return await new Promise((resolve, reject) => {
        this._buffer = "";
        this._waiting = {
          resolve, reject,
          timer: setTimeout(() => {
            this._waiting = null;
            reject(new Error(`ELM read timeout (${cmd})`));
          }, READ_TIMEOUT_MS),
        };
        this.transport.write(cmd + "\r").catch(reject);
      });
    } finally {
      release();
    }
  }

  async _init() {
    const cmds = [
      { cmd: "ATZ",  delay: POST_RESET_DELAY_MS, label: "reset" },
      { cmd: "ATE0", delay: 50, label: "echo off" },
      { cmd: "ATL0", delay: 50, label: "linefeeds off" },
      { cmd: "ATS0", delay: 50, label: "spaces off" },
      { cmd: "ATH0", delay: 50, label: "headers off" },
      { cmd: "ATSP0", delay: 100, label: "auto protocol" },
    ];
    for (const { cmd, delay, label } of cmds) {
      try {
        const resp = await this._send(cmd);
        this._trace("info", `${cmd} (${label}) → ${resp.slice(0, 32)}`);
      } catch (err) {
        this._trace("warn", `${cmd} (${label}) — ${err.message}; continuing`);
      }
      await sleep(delay);
    }
  }

  _parseResponse(text, mode = "01", pid = "0C") {
    // Normalize: strip ALL whitespace and uppercase so we can handle both
    // ATS1 (spaces on, "41 0C 1A F8") and ATS0 (spaces off, "410C1AF8")
    // responses. Also handles multi-line responses with \r\n by collapsing
    // them into one continuous hex stream.
    const stripped = String(text).replace(/[\s>]/g, "").toUpperCase();
    // Bail on the common error replies before we try to match.
    if (!stripped || /^NODATA|^STOPPED|^\?/.test(stripped)) return null;
    const expected = (parseInt(mode, 16) + 0x40).toString(16).toUpperCase().padStart(2, "0");
    const marker = expected + pid.toUpperCase().padStart(2, "0");
    const idx = stripped.indexOf(marker);
    if (idx < 0) return null;
    const dataHex = stripped.slice(idx + marker.length);
    const bytes = [];
    for (let i = 0; i + 1 < dataHex.length; i += 2) {
      const b = parseInt(dataHex.slice(i, i + 2), 16);
      if (Number.isNaN(b)) break;
      bytes.push(b);
    }
    return bytes;
  }

  async readRPM()       { const b = this._parseResponse(await this._send("010C"), "01", "0C"); return (!b || b.length < 2) ? null : Math.round(((b[0] * 256) + b[1]) / 4); }
  async readSpeedKph()  { const b = this._parseResponse(await this._send("010D"), "01", "0D"); return b?.[0] ?? null; }
  async readCoolantC()  { const b = this._parseResponse(await this._send("0105"), "01", "05"); return b?.[0] != null ? b[0] - 40 : null; }
  async readIATC()      { const b = this._parseResponse(await this._send("010F"), "01", "0F"); return b?.[0] != null ? b[0] - 40 : null; }
  async readTPS()       { const b = this._parseResponse(await this._send("0111"), "01", "11"); return b?.[0] != null ? Math.round((b[0] * 100) / 255) : null; }
  async readMAFgs()     { const b = this._parseResponse(await this._send("0110"), "01", "10"); return (!b || b.length < 2) ? null : Math.round(((b[0] * 256) + b[1]) / 100); }
  async readMAPkpa()    { const b = this._parseResponse(await this._send("010B"), "01", "0B"); return b?.[0] ?? null; }
  async readBatteryV()  { const r = await this._send("ATRV"); const m = String(r).match(/(\d+\.\d+)/); return m ? parseFloat(m[1]) : null; }
  // ── Extra gauges (added v23) ──────────────────────────────────────────────
  // Engine Load: 0-100% (PID 04, single byte A, %=A*100/255)
  async readEngineLoad()    { const b = this._parseResponse(await this._send("0104"), "01", "04"); return b?.[0] != null ? Math.round((b[0] * 100) / 255) : null; }
  // Short-Term Fuel Trim Bank 1: -100% to +99.2% (PID 06, A, %=(A-128)*100/128)
  async readSTFT()          { const b = this._parseResponse(await this._send("0106"), "01", "06"); return b?.[0] != null ? Math.round(((b[0] - 128) * 100 / 128) * 10) / 10 : null; }
  // Long-Term Fuel Trim Bank 1: same formula as STFT (PID 07)
  async readLTFT()          { const b = this._parseResponse(await this._send("0107"), "01", "07"); return b?.[0] != null ? Math.round(((b[0] - 128) * 100 / 128) * 10) / 10 : null; }
  // Timing Advance °: -64 to 63.5 (PID 0E, A, °=(A-128)/2)
  async readTimingAdv()     { const b = this._parseResponse(await this._send("010E"), "01", "0E"); return b?.[0] != null ? Math.round((b[0] - 128) / 2 * 10) / 10 : null; }
  // Engine Oil Temp °C: -40 to 215 (PID 5C, A, °C=A-40)
  async readOilTempC()      { const b = this._parseResponse(await this._send("015C"), "01", "5C"); return b?.[0] != null ? b[0] - 40 : null; }

  /**
   * Mode 22 (Ford / UDS) — manufacturer-specific Read Data By Identifier.
   * `pidHex` is a 4-char hex string, e.g. "1940" for Spark Advance.
   * Returns the raw byte array (after the `62 <pid>` echo), or null on
   * NO DATA / negative response.
   *
   * This is the foundation for FORScan-style live data; the higher-level
   * Ford PID catalog (ford-pids.js) wraps this with friendly decoders.
   */
  async read22Pid(pidHex) {
    const pid = pidHex.toUpperCase().padStart(4, "0");
    const raw = await this._send("22" + pid);
    const stripped = String(raw).replace(/[\s>]/g, "").toUpperCase();
    if (!stripped || /^NODATA|^STOPPED|^\?|7F22/.test(stripped)) return null;
    // Look for the positive response marker: 62 <pid>
    const marker = "62" + pid;
    const idx = stripped.indexOf(marker);
    if (idx < 0) return null;
    const dataHex = stripped.slice(idx + marker.length);
    const out = [];
    for (let i = 0; i + 1 < dataHex.length; i += 2) {
      const b = parseInt(dataHex.slice(i, i + 2), 16);
      if (Number.isNaN(b)) break;
      out.push(b);
    }
    return out;
  }

  async scanDTCs() {
    const r = await this._send("03");
    // Same fix as _parseResponse — handle both ATS0 (no spaces) and ATS1.
    const stripped = String(r).replace(/[\s>]/g, "").toUpperCase();
    const idx = stripped.indexOf("43");
    if (idx < 0) return [];
    // Bytes after "43": on CAN/ISO-15765 (every OBD-II car from 2008+) the
    // first byte is the COUNT of stored DTCs, NOT part of a code. Skipping
    // this byte is critical — otherwise codes get shifted one position and
    // P0420 reads as P0204 (real bug from a Ford F-150 user).
    const dataHex = stripped.slice(idx + 2);
    if (dataHex.length < 2) return [];
    const count = parseInt(dataHex.slice(0, 2), 16);
    if (Number.isNaN(count) || count === 0) return [];
    const codesHex = dataHex.slice(2);
    const codes = [];
    for (let i = 0; i + 3 < codesHex.length && codes.length < count; i += 4) {
      const b1 = parseInt(codesHex.slice(i, i + 2), 16);
      const b2 = parseInt(codesHex.slice(i + 2, i + 4), 16);
      if (Number.isNaN(b1) || Number.isNaN(b2)) break;
      if (b1 === 0 && b2 === 0) continue;
      const letter = ["P", "C", "B", "U"][(b1 & 0xC0) >> 6];
      const d1 = (b1 & 0x30) >> 4;
      const d2 = b1 & 0x0F;
      const d3 = (b2 & 0xF0) >> 4;
      const d4 = b2 & 0x0F;
      codes.push(`${letter}${d1}${d2.toString(16)}${d3.toString(16)}${d4.toString(16)}`.toUpperCase());
    }
    return codes;
  }

  async clearDTCs() { await this._send("04"); return true; }

  async disconnect() {
    try { await this.transport?.disconnect?.(); } catch (err) { console.debug("[elm327] disconnect non-fatal:", err?.message); }
    this.connected = false;
  }
}
