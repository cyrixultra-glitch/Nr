/**
 * Quick smoke test for ELM327Client._parseResponse — the bug that left
 * every gauge blank when ATS0 (spaces-off) was set in the init sequence.
 *
 * Run with:  node /app/frontend/src/lib/obd/elm327-client.test.js
 */
import { ELM327Client } from "./elm327-client.js";

// Stub transport so we can construct the client without a real connection
const stubTransport = {
  kind: "stub", name: "stub", onData() {}, async connect() {}, async write() {}, async disconnect() {},
  setLogger() {},
};

const c = new ELM327Client(stubTransport);

function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "✓" : "✗"} ${name} — got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
  if (!ok) process.exitCode = 1;
}

// 1. Spaces-on (ATS1) RPM response: 41 0C 1A F8 → ((0x1A<<8)|0xF8)/4 = 1726
check("ATS1 RPM bytes", c._parseResponse("41 0C 1A F8", "01", "0C"), [0x1A, 0xF8]);

// 2. Spaces-off (ATS0) RPM response: 410C1AF8
check("ATS0 RPM bytes", c._parseResponse("410C1AF8", "01", "0C"), [0x1A, 0xF8]);

// 3. With trailing > prompt and \r noise
check("noisy RPM", c._parseResponse("\r\n410C1AF8\r\n>", "01", "0C"), [0x1A, 0xF8]);

// 4. NO DATA → null
check("NO DATA", c._parseResponse("NO DATA", "01", "0C"), null);

// 5. Wrong PID (asked 0C, got 0D) → null
check("wrong PID", c._parseResponse("410D1AF8", "01", "0C"), null);

// 6. Speed (single byte) ATS0
check("ATS0 speed", c._parseResponse("410D55", "01", "0D"), [0x55]);

// 7. Multi-ECU response with ATS0 (response repeats from each ECU) — caller
// only consumes the first N bytes anyway, so we accept "starts with" semantics.
const r = c._parseResponse("41 0C 1A F8\r\n41 0C 1A F8", "01", "0C");
check("multi-ECU first two bytes", [r[0], r[1]], [0x1A, 0xF8]);

console.log("\nSmoke test complete.");
