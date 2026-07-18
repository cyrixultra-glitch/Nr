/**
 * UDS (Unified Diagnostic Services, ISO 14229) client over ELM327.
 *
 * ── Scope ────────────────────────────────────────────────────────────────
 * This is an EXPERIMENTAL **read-only** scaffold for ECU identification and
 * diagnostic-session probing. It is the foundation for future write/flash
 * functionality (Mode 0x2E WriteDataByIdentifier, Mode 0x34/0x36/0x37
 * RequestDownload/TransferData/RequestTransferExit) which require proprietary
 * Ford seed/key (0x27 SecurityAccess) algorithms that are NOT included here.
 *
 * ── Wire format ──────────────────────────────────────────────────────────
 * UDS rides on ISO-15765-2 (ISO-TP) over CAN. The ELM327 v1.4b+ handles ISO-TP
 * RX framing transparently when ATCAF1 (CAN-auto-format) is on — meaning
 * multi-frame responses (e.g. VIN, 17 bytes) come back already concatenated.
 *
 * Standard OBD-II "physical" addresses:
 *   - Functional request:  0x7DF (all modules)
 *   - PCM request:         0x7E0  → response 0x7E8
 *   - TCM request:         0x7E1  → response 0x7E9
 *
 * Setup commands:
 *   AT SP 6     ISO-15765-4 CAN 11-bit 500kbps (standard for 2008+ vehicles)
 *   AT SH 7E0   tx header → PCM
 *   AT CRA 7E8  rx filter → PCM only
 *   AT FC SH 7E0    Flow-control tx header
 *   AT FC SD 30 00 00   Flow-control payload (continue, BS=0, STmin=0)
 *   AT FC SM 1  Flow-control mode 1 (use the data above)
 *
 * ── Why this matters ─────────────────────────────────────────────────────
 * 99% of OBD-II apps stop at Mode 01 (live data) + Mode 03 (DTCs). Real
 * tune-management apps (SCT, HP Tuners, FORScan) speak UDS to read the
 * calibration ID, software version, and — with the right key — write new
 * fuel/spark/boost tables straight to flash. We expose the read-only half
 * here; the write half ships behind a feature flag once we add a license
 * loader for the seed/key dictionaries.
 */

const PCM_TX = "7E0";
const PCM_RX = "7E8";

const SERVICE = {
  DiagnosticSessionControl:  0x10,
  ECUReset:                   0x11,
  ClearDTC:                   0x14,
  ReadDTCInformation:         0x19,
  ReadDataByIdentifier:       0x22,
  SecurityAccess:             0x27,
  CommunicationControl:       0x28,
  WriteDataByIdentifier:      0x2E,
  RoutineControl:             0x31,
  RequestDownload:            0x34,
  TransferData:               0x36,
  RequestTransferExit:        0x37,
  TesterPresent:              0x3E,
};

// Standard ISO 14229 Data Identifiers (DIDs) used for ECU identification.
// Ford uses these on PCM modules from ~2008-2020 (F-Series gen 12/13).
const DID = {
  VIN:                          0xF190, // 17 ASCII chars
  EcuSerialNumber:              0xF18C,
  SystemSupplierEcuHardware:    0xF191,
  SystemSupplierEcuHwNum:       0xF193,
  SwVersion:                    0xF195,
  CalibrationId:                0xF18B, // Ford calibration ID — primary tuning fingerprint
  ProgrammingDate:              0xF199,
  CalibrationDataNumber:        0xF18C,
  VehicleManufacturerEcuHwVer:  0xF1A0,
  VehicleManufacturerSpareNum:  0xF187,
};

const NRC_NAMES = {
  0x10: "generalReject",
  0x11: "serviceNotSupported",
  0x12: "subFunctionNotSupported",
  0x13: "incorrectMessageLengthOrInvalidFormat",
  0x22: "conditionsNotCorrect",
  0x31: "requestOutOfRange",
  0x33: "securityAccessDenied",
  0x35: "invalidKey",
  0x36: "exceedNumberOfAttempts",
  0x37: "requiredTimeDelayNotExpired",
  0x70: "uploadDownloadNotAccepted",
  0x71: "transferDataSuspended",
  0x72: "generalProgrammingFailure",
  0x78: "responsePending",
  0x7E: "subFunctionNotSupportedInActiveSession",
  0x7F: "serviceNotSupportedInActiveSession",
};

const hexByte = (n) => n.toString(16).toUpperCase().padStart(2, "0");
const hexWord = (n) => n.toString(16).toUpperCase().padStart(4, "0");

export class UDSClient {
  /**
   * @param {ELM327Client} elm — already-connected client
   */
  constructor(elm) {
    this.elm = elm;
    this.configured = false;
  }

  /** One-time setup: switch to CAN-11/500k and configure flow control. */
  async configureForCAN() {
    if (this.configured) return;
    const cmds = [
      "ATSP6",        // ISO-15765-4 CAN 11-bit 500 kbps
      "ATCAF1",       // Auto-format on (PCI byte managed by ELM)
      `ATSH${PCM_TX}`,
      `ATCRA${PCM_RX}`,
      `ATFCSH${PCM_TX}`,
      "ATFCSD300000", // Continue, BS=0, STmin=0
      "ATFCSM1",
    ];
    for (const c of cmds) {
      try { await this.elm._send(c); } catch { /* non-fatal init */ }
    }
    this.configured = true;
  }

  /**
   * Send a raw UDS service request and return the parsed response bytes
   * (everything after the positive-response SID).
   *
   * Throws on a Negative Response (0x7F …) with the NRC name attached.
   */
  async _request(serviceId, payload = []) {
    await this.configureForCAN();
    const bytes = [serviceId, ...payload];
    const hex = bytes.map(hexByte).join("");
    const raw = await this.elm._send(hex);
    const stripped = String(raw).replace(/[\s>]/g, "").toUpperCase();
    if (!stripped || /NODATA|STOPPED|^\?|CANERROR|BUSINIT|UNABLETOCONNECT/i.test(stripped)) {
      throw new Error(`No UDS response (raw: ${stripped.slice(0, 40) || "(empty)"})`);
    }
    // Negative response: 7F <serviceId> <NRC>
    const negIdx = stripped.indexOf("7F" + hexByte(serviceId));
    if (negIdx >= 0) {
      const nrc = parseInt(stripped.slice(negIdx + 4, negIdx + 6), 16);
      const name = NRC_NAMES[nrc] || `NRC_0x${hexByte(nrc)}`;
      throw new Error(`UDS negative response: ${name} (0x${hexByte(nrc)})`);
    }
    // Positive response: <serviceId + 0x40> <data...>
    const posSid = hexByte(serviceId + 0x40);
    const posIdx = stripped.indexOf(posSid);
    if (posIdx < 0) {
      throw new Error(`Unexpected UDS response: ${stripped.slice(0, 64)}`);
    }
    const dataHex = stripped.slice(posIdx + 2);
    const out = [];
    for (let i = 0; i + 1 < dataHex.length; i += 2) {
      const b = parseInt(dataHex.slice(i, i + 2), 16);
      if (Number.isNaN(b)) break;
      out.push(b);
    }
    return out;
  }

  // ── 0x10 DiagnosticSessionControl ──────────────────────────────────────
  async startSession(sessionType = 0x01) {
    const r = await this._request(SERVICE.DiagnosticSessionControl, [sessionType]);
    // Response: [sessionType, P2_hi, P2_lo, P2*_hi, P2*_lo]
    return {
      sessionType: r[0],
      p2Ms:  r.length >= 3  ? (r[1] << 8) | r[2]     : null,
      p2sMs: r.length >= 5 ? ((r[3] << 8) | r[4]) * 10 : null,
    };
  }

  // ── 0x22 ReadDataByIdentifier ──────────────────────────────────────────
  async readDID(did) {
    const r = await this._request(SERVICE.ReadDataByIdentifier, [(did >> 8) & 0xFF, did & 0xFF]);
    // Response: [didHi, didLo, ...data]
    if (r.length < 2) throw new Error("Short DID response");
    return r.slice(2);
  }

  async readDIDAsString(did) {
    const bytes = await this.readDID(did);
    return bytesToAscii(bytes);
  }

  async readVIN()             { return this.readDIDAsString(DID.VIN); }
  async readCalibrationId()   { return this.readDIDAsString(DID.CalibrationId); }
  async readEcuSerial()       { return this.readDIDAsString(DID.EcuSerialNumber); }
  async readSwVersion()       { return this.readDIDAsString(DID.SwVersion); }
  async readEcuHardware()     { return this.readDIDAsString(DID.SystemSupplierEcuHardware); }
  async readProgrammingDate() {
    const b = await this.readDID(DID.ProgrammingDate);
    if (b.length < 4) return null;
    // BCD encoded YYYYMMDD typical for Ford
    return `${hexByte(b[0])}${hexByte(b[1])}-${hexByte(b[2])}-${hexByte(b[3])}`;
  }

  /** Read every standard ID DID we know about. Returns {did: value|error}. */
  async readEcuIdentification() {
    const results = {};
    const targets = [
      ["vin",              DID.VIN,                          asciiOf],
      ["calibrationId",    DID.CalibrationId,                asciiOf],
      ["ecuSerial",        DID.EcuSerialNumber,              asciiOf],
      ["swVersion",        DID.SwVersion,                    asciiOf],
      ["ecuHardware",      DID.SystemSupplierEcuHardware,    asciiOf],
      ["spareNumber",      DID.VehicleManufacturerSpareNum,  asciiOf],
    ];
    for (const [key, did, decode] of targets) {
      try {
        const raw = await this.readDID(did);
        results[key] = { ok: true, value: decode(raw), raw: raw.map(hexByte).join(" ") };
      } catch (err) {
        results[key] = { ok: false, error: err.message || String(err) };
      }
    }
    return results;
  }

  // ── 0x3E TesterPresent (keep extended session alive) ───────────────────
  async testerPresent() { return this._request(SERVICE.TesterPresent, [0x00]); }

  // ── 0x27 SecurityAccess — stubbed ──────────────────────────────────────
  /**
   * Returns the 4-byte seed from the ECU at the given level. The corresponding
   * key derivation is vehicle-proprietary (Ford has multiple algorithms across
   * model years) and is NOT shipped with this app for legal reasons. To
   * unlock write mode, a future build will load an external `.seedkey` file.
   */
  async requestSeed(level = 0x01) {
    const r = await this._request(SERVICE.SecurityAccess, [level]);
    return r; // first byte echoes level; rest is the seed
  }

  // ── DRY-RUN write scaffold ─────────────────────────────────────────────
  /**
   * Build (but do NOT send) the byte stream for a WriteDataByIdentifier
   * request. Returns the hex string we WOULD transmit. Used by the ECU
   * Tools UI to show users what an actual flash command would look like
   * without ever touching the ECU.
   */
  buildWriteDIDFrame(did, data) {
    const bytes = [SERVICE.WriteDataByIdentifier, (did >> 8) & 0xFF, did & 0xFF, ...data];
    return bytes.map(hexByte).join(" ");
  }

  buildRequestDownloadFrame({ addr, size, formatId = 0x00 }) {
    // Standard UDS RequestDownload frame: [0x34, dfi, alfid, addr..., size...]
    const addrBytes = uintToBytes(addr, 4);
    const sizeBytes = uintToBytes(size, 4);
    // addressAndLengthFormatIdentifier: high nibble = addr bytes, low = len bytes
    const alfid = (addrBytes.length << 4) | sizeBytes.length;
    const bytes = [SERVICE.RequestDownload, formatId, alfid, ...addrBytes, ...sizeBytes];
    return bytes.map(hexByte).join(" ");
  }
}

// ── helpers ──────────────────────────────────────────────────────────────
// UDS DIDs (Data Identifiers) are fixed-width byte buffers on the wire,
// so Ford commonly pads them with 0x00 / 0xFF / 0x20 to fill the length
// declared in the ECU strategy. Older versions of this decoder rendered
// those padding bytes as literal "." characters, causing VINs to appear
// as `1FT.FW1EG8G.FA90140...` in the UI instead of `1FTFW1EG8GFA90140`.
//
// New behavior:
//   1) Strip trailing padding bytes (null, 0xFF, 0xAA — the three we see
//      most from Ford PCMs) before decoding.
//   2) Filter non-printable bytes OUT of the middle of the string
//      instead of replacing them with a placeholder. If the caller
//      really wants to see raw bytes, `raw` is available on the parent
//      result object as a hex string.
//   3) Also trim ASCII whitespace at the edges.
function bytesToAscii(b) {
  if (!Array.isArray(b) || b.length === 0) return "";
  const PAD = new Set([0x00, 0xFF, 0xAA, 0x20]);
  // Strip trailing padding.
  let end = b.length;
  while (end > 0 && PAD.has(b[end - 1])) end -= 1;
  // Strip leading padding too — Ford's alignment sometimes puts pad bytes at
  // the front on 32-bit-aligned buffers.
  let start = 0;
  while (start < end && PAD.has(b[start])) start += 1;
  // Now decode only the printable subset; drop non-printable bytes silently.
  let out = "";
  for (let i = start; i < end; i++) {
    const c = b[i];
    if (c >= 0x20 && c < 0x7F) out += String.fromCharCode(c);
  }
  return out.trim();
}
const asciiOf = bytesToAscii;

function uintToBytes(n, byteCount) {
  const out = new Array(byteCount);
  for (let i = byteCount - 1; i >= 0; i--) {
    out[i] = n & 0xFF;
    n >>>= 8;
  }
  return out;
}

export const UDS_SERVICES = SERVICE;
export const UDS_DIDS = DID;
