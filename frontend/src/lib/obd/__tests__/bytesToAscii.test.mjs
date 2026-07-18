// Pure-function test for bytesToAscii — mirrors the implementation in uds-client.js.
// Runs standalone in Node (no Jest required) so we can validate offline.

function bytesToAscii(b) {
  if (!Array.isArray(b) || b.length === 0) return "";
  const PAD = new Set([0x00, 0xFF, 0xAA, 0x20]);
  let end = b.length;
  while (end > 0 && PAD.has(b[end - 1])) end -= 1;
  let start = 0;
  while (start < end && PAD.has(b[start])) start += 1;
  let out = "";
  for (let i = start; i < end; i++) {
    const c = b[i];
    if (c >= 0x20 && c < 0x7F) out += String.fromCharCode(c);
  }
  return out.trim();
}

const VIN = "1FTFW1EG8GFA90140";
const vinBytes = [...VIN].map(ch => ch.charCodeAt(0));

const tests = [
  {
    name: "VIN with trailing 0x00 padding (Ford legacy)",
    input: [...vinBytes, 0x00, 0x00, 0x00],
    expect: VIN,
  },
  {
    name: "VIN with trailing 0xFF padding (Ford newer PCMs)",
    input: [...vinBytes, 0xFF, 0xFF, 0xFF],
    expect: VIN,
  },
  {
    name: "VIN with mixed 0x00/0xFF/0xAA/0x20 padding both sides",
    input: [0x00, 0x20, ...vinBytes, 0xAA, 0xFF, 0x00],
    expect: VIN,
  },
  {
    name: "Preserves legitimate 0x2E dots in software version",
    input: [...'783.4020153.62'].map(ch => ch.charCodeAt(0)).concat([0x00, 0x00]),
    expect: "783.4020153.62",
  },
  {
    name: "Filters non-printable bytes between printable ones (no dot placeholder)",
    input: [0x41, 0x01, 0x42, 0x02, 0x43], // A\x01B\x02C
    expect: "ABC",
  },
  {
    name: "All-padding input returns empty string",
    input: [0x00, 0xFF, 0xAA, 0x20],
    expect: "",
  },
  {
    name: "Empty input returns empty string",
    input: [],
    expect: "",
  },
  {
    name: "Non-array input returns empty string",
    input: null,
    expect: "",
  },
  {
    name: "Calibration ID typical pattern",
    input: [...'JL3A-14C204-BC'].map(c => c.charCodeAt(0)).concat([0x00, 0x00, 0x00, 0x00]),
    expect: "JL3A-14C204-BC",
  },
];

let pass = 0, fail = 0;
for (const t of tests) {
  const got = bytesToAscii(t.input);
  const ok = got === t.expect;
  if (ok) { pass++; console.log(`PASS  ${t.name}  =>  "${got}"`); }
  else { fail++; console.log(`FAIL  ${t.name}\n  expected: "${t.expect}"\n  got:      "${got}"`); }
}
console.log(`\n${pass} passed, ${fail} failed of ${tests.length}`);
process.exit(fail === 0 ? 0 : 1);
