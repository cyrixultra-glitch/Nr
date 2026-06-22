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
    return new Promise((resolve, reject) => {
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

  async scanDTCs() {
    const r = await this._send("03");
    // Same fix as _parseResponse — handle both ATS0 (no spaces) and ATS1.
    const stripped = String(r).replace(/[\s>]/g, "").toUpperCase();
    const idx = stripped.indexOf("43");
    if (idx < 0) return [];
    const dataHex = stripped.slice(idx + 2);
    const data = [];
    for (let i = 0; i + 1 < dataHex.length; i += 2) {
      const b = parseInt(dataHex.slice(i, i + 2), 16);
      if (Number.isNaN(b)) break;
      data.push(b);
    }
    const codes = [];
    for (let i = 0; i + 1 < data.length; i += 2) {
      if (data[i] === 0 && data[i + 1] === 0) continue;
      const letter = ["P", "C", "B", "U"][(data[i] & 0xC0) >> 6];
      const d1 = (data[i] & 0x30) >> 4;
      const d2 = data[i] & 0x0F;
      const d3 = (data[i + 1] & 0xF0) >> 4;
      const d4 = data[i + 1] & 0x0F;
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
