// ---------------------------------------------------------------------------
// elm327.js - speaks the ELM327 language to the adapter and decodes the
// car's answers. The BLE part (ble.js) only moves text back and forth;
// everything about OBD2 lives here.
//
// OBD2 "modes" (services) used by this app:
//   01  live data             02  freeze frame (snapshot when a code set)
//   03  stored codes          04  CLEAR codes (only when you confirm in the app)
//   06  test results (misfire counts)
//   07  pending codes         09  vehicle info (VIN)    0A  permanent codes
//   22  manufacturer data (only for the Extras page, read-only)
//
// SAFETY: this app is read-only. assertReadOnly() refuses anything that
// could write to or reprogram the car. The only change it can make is
// clearing codes (mode 04), and only through clearCodes().
// ---------------------------------------------------------------------------

import { PID_BY_NUMBER, decodePid, parseSupportedBitmask, pidHex } from './pids.js';
import { decodeDtcBytes } from './dtc.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Safety filter -----------------------------------------------

// Adapter settings we allow (these only change the adapter, not the car).
const SAFE_AT = /^AT(Z|D|WS|I|RV|DP|DPN|E[01]|L[01]|S[01]|H[01]|AT[0-2]|SP0|ST[0-9A-F]{2}|SH[0-9A-F]{3}|SH[0-9A-F]{6}|CAF[01])$/;
// OBD modes we allow. 04 (clear codes) is handled separately.
const READ_MODES = new Set(['01', '02', '03', '06', '07', '09', '0A', '21', '22']);

export function assertReadOnly(command, allowClear = false) {
  const c = command.replace(/\s+/g, '').toUpperCase();
  if (c.startsWith('AT')) {
    if (!SAFE_AT.test(c)) throw new Error(`Blocked adapter command ${c} (not on the safe list)`);
    return;
  }
  if (!/^[0-9A-F]+$/.test(c) || c.length % 2) throw new Error(`Blocked odd command ${c}`);
  const mode = c.slice(0, 2);
  if (mode === '04' && allowClear && c === '04') return;
  if (!READ_MODES.has(mode)) throw new Error(`Blocked mode ${mode}: this app never writes to the car`);
}

// ---------- Parsing helpers (pure functions, easy to test) ----------------

const ERRORS = ['NO DATA', 'UNABLE TO CONNECT', 'CAN ERROR', 'BUS ERROR', 'BUS BUSY',
  'FB ERROR', 'DATA ERROR', 'BUFFER FULL', 'STOPPED', 'ERROR', '?'];

/** Split a raw reply into clean lines, dropping echo and "SEARCHING...". */
export function cleanLines(raw, command = '') {
  const cmd = command.replace(/\s+/g, '').toUpperCase();
  return raw
    .replace(/>/g, '')
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => l && l.replace(/\s+/g, '').toUpperCase() !== cmd)
    .filter((l) => !/^SEARCHING/i.test(l) && !/^BUS INIT/i.test(l));
}

/** Return the error text if the reply is an error, or null. */
export function replyError(lines) {
  const joined = lines.join(' ').toUpperCase();
  if (!lines.length) return 'NO DATA';
  for (const e of ERRORS) {
    if (e === '?' ? lines.some((l) => l.trim() === '?') : joined.includes(e)) return e;
  }
  return null;
}

export function hexToBytes(hex) {
  const out = [];
  for (let i = 0; i + 1 < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

/**
 * Turn reply lines into a list of messages (arrays of bytes).
 * Handles long CAN replies that come in numbered pieces, like:
 *   014            <- total byte count (hex)
 *   0:490201314731 <- piece 0
 *   1:4A433534...  <- piece 1
 */
export function parseMessages(lines) {
  const msgs = [];
  let current = null;
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, '').toUpperCase();
    if (!line) continue;
    if (/^[0-9A-F]{3}$/.test(line)) {               // length header of a long message
      current = { len: parseInt(line, 16), hex: '' };
      msgs.push(current);
      continue;
    }
    const piece = line.match(/^([0-9A-F]):([0-9A-F]*)$/);
    if (piece) {                                    // numbered piece of a long message
      if (!current) { current = { len: null, hex: '' }; msgs.push(current); }
      current.hex += piece[2];
      continue;
    }
    if (/^[0-9A-F]+$/.test(line) && line.length % 2 === 0) {
      msgs.push({ len: null, hex: line });          // normal single message
      current = null;
    }
  }
  return msgs.map((m) => {
    const b = hexToBytes(m.hex);
    return m.len ? b.slice(0, m.len) : b;
  });
}

/**
 * Decode a mode 01 (or mode 02) reply that may hold several PIDs.
 * Returns { pid: value }. For mode 02 each PID is followed by a frame number.
 */
export function parsePidReply(msgs, mode = 0x01) {
  const service = 0x40 + mode;
  const values = {};
  for (const msg of msgs) {
    if (msg[0] !== service) continue;
    let i = 1;
    while (i < msg.length) {
      const pid = msg[i];
      const def = PID_BY_NUMBER.get(pid);
      if (!def) break;                              // unknown PID: can't know its length
      const start = i + 1 + (mode === 0x02 ? 1 : 0);
      const data = msg.slice(start, start + def.bytes);
      if (data.length < 1) break;
      if (!(pid in values)) values[pid] = decodePid(pid, data);
      i = start + def.bytes;
    }
  }
  return values;
}

/** Decode trouble codes from a mode 03 / 07 / 0A reply. */
export function parseDtcReply(msgs, service, isCan) {
  const codes = [];
  for (const msg of msgs) {
    if (msg[0] !== service) continue;
    // CAN cars send a count byte first; older cars send 3 codes per line.
    const data = isCan ? msg.slice(2, 2 + 2 * (msg[1] ?? 0)) : msg.slice(1);
    for (let i = 0; i + 1 < data.length; i += 2) {
      if (data[i] === 0 && data[i + 1] === 0) continue;   // padding
      const code = decodeDtcBytes(data[i], data[i + 1]);
      if (!codes.includes(code)) codes.push(code);
    }
  }
  return codes;
}

/** Decode text (VIN, calibration ID, ECU name) from a mode 09 reply. */
export function parseMode09Text(msgs, pid) {
  const parts = msgs
    .filter((m) => m[0] === 0x49 && m[1] === pid)
    .sort((a, b) => a[2] - b[2])          // older cars: byte 2 is the piece number
    .map((m) => m.slice(3));
  const bytes = parts.flat();
  return String.fromCharCode(...bytes.filter((b) => b >= 0x20 && b < 0x7f)).trim();
}

/** Decode mode 06 test results: records of 9 bytes after the 0x46 byte. */
export function parseMode06(msgs) {
  const records = [];
  for (const msg of msgs) {
    if (msg[0] !== 0x46) continue;
    for (let i = 1; i + 9 <= msg.length; i += 9) {
      const [mid, tid, uasid, v1, v2, n1, n2, x1, x2] = msg.slice(i, i + 9);
      records.push({ mid, tid, uasid, value: v1 * 256 + v2, min: n1 * 256 + n2, max: x1 * 256 + x2 });
    }
  }
  return records;
}

/** Decode readiness monitors from mode 01 PID 01 (bytes A B C D). */
export function parseReadiness([a = 0, b = 0, c = 0, d = 0]) {
  const mil = !!(a & 0x80);
  const dtcCount = a & 0x7f;
  const diesel = !!(b & 0x08);
  const monitors = [];
  const add = (name, availBit, incompleteBit, availByte, incByte) => {
    const available = !!(availByte & (1 << availBit));
    monitors.push({ name, available, complete: available && !(incByte & (1 << incompleteBit)) });
  };
  // Always-running ("continuous") monitors.
  add('Misfire', 0, 4, b, b);
  add('Fuel system', 1, 5, b, b);
  add('Components', 2, 6, b, b);
  const list = diesel
    ? [[0, 'NMHC catalyst'], [1, 'NOx / SCR'], [3, 'Boost pressure'], [5, 'Exhaust gas sensor'], [6, 'Particulate filter'], [7, 'EGR / VVT']]
    : [[0, 'Catalyst'], [1, 'Heated catalyst'], [2, 'Evaporative system'], [3, 'Secondary air'], [5, 'Oxygen sensor'], [6, 'Oxygen sensor heater'], [7, 'EGR / VVT']];
  for (const [bit, name] of list) add(name, bit, bit, c, d);
  return { mil, dtcCount, diesel, monitors };
}

// ---------- The car, through a real adapter -------------------------------

// PIDs with a known, fixed length can be asked for several at once on
// newer (CAN) cars, which makes the gauges update faster.
const MAX_PIDS_PER_REQUEST = 6;

export class ObdCar {
  /** @param {import('./ble.js').BleTransport} transport */
  constructor(transport) {
    this.t = transport;
    this.isCan = false;
    this.protocol = '';
    this.protocolName = '';
    this.adapterVersion = '';
    this.supported = new Set();
    this.batchOk = true;
  }

  /** Send a command after the safety check, and return clean lines. */
  async cmd(command, timeoutMs = 4000, allowClear = false) {
    assertReadOnly(command, allowClear);
    const raw = await this.t.send(command, timeoutMs);
    return cleanLines(raw, command);
  }

  /** Send an OBD request and return decoded messages, or [] if no data. */
  async request(command, timeoutMs = 4000) {
    const lines = await this.cmd(command, timeoutMs);
    const err = replyError(lines);
    if (err === 'NO DATA') return [];
    if (err) throw new Error(`Car replied "${err}" to ${command}`);
    return parseMessages(lines);
  }

  /** Set up the adapter and find the car's protocol. */
  async connect(progress = () => {}) {
    progress('Resetting adapter...');
    const reset = await this.cmd('ATZ', 5000);
    this.adapterVersion = reset.find((l) => /ELM|v\d/i.test(l)) || reset.join(' ');
    await sleep(300);
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1', 'ATSP0']) await this.cmd(c);

    progress('Talking to the car (this can take 10 seconds)...');
    const first = await this.cmd('0100', 20000);
    const err = replyError(first);
    if (err) {
      throw new Error(err === 'UNABLE TO CONNECT' || err === 'NO DATA'
        ? 'The adapter is on, but the car did not answer. Turn the ignition ON (or start the engine) and try again.'
        : `The car replied "${err}". Try again with the ignition on.`);
    }
    const dpn = (await this.cmd('ATDPN')).join('').replace(/^A/i, '').trim().toUpperCase();
    this.protocol = dpn;
    this.isCan = ['6', '7', '8', '9', 'A', 'B', 'C'].includes(dpn);
    this.protocolName = (await this.cmd('ATDP')).join(' ');

    progress('Checking which values this car supports...');
    await this.loadSupported(parseMessages(first));
    return { protocol: this.protocolName, adapter: this.adapterVersion };
  }

  async loadSupported(firstMsgs) {
    this.supported = new Set();
    let msgs = firstMsgs;
    for (let base = 0x00; base <= 0xa0; base += 0x20) {
      if (base > 0) {
        if (!this.supported.has(base)) break;          // car says "no more groups"
        msgs = await this.request('01' + pidHex(base));
      }
      for (const m of msgs) {
        if (m[0] === 0x41 && m[1] === base) parseSupportedBitmask(base, m.slice(2, 6)).forEach((p) => this.supported.add(p));
      }
    }
  }

  /** Read live values. Returns { pid: metricValue }. */
  async readPids(pids) {
    const wanted = pids.filter((p) => this.supported.has(p) && PID_BY_NUMBER.has(p));
    const values = {};
    const batchable = this.isCan && this.batchOk ? wanted.filter((p) => !PID_BY_NUMBER.get(p).single) : [];
    const singles = wanted.filter((p) => !batchable.includes(p));
    for (let i = 0; i < batchable.length; i += MAX_PIDS_PER_REQUEST) {
      const group = batchable.slice(i, i + MAX_PIDS_PER_REQUEST);
      const got = parsePidReply(await this.request('01' + group.map(pidHex).join('')));
      Object.assign(values, got);
      // If a batch came back empty, this car doesn't like batches: ask one by one.
      if (group.length > 1 && Object.keys(got).length === 0) {
        this.batchOk = false;
        singles.push(...group);
      }
    }
    for (const p of singles) Object.assign(values, parsePidReply(await this.request('01' + pidHex(p))));
    return values;
  }

  /** Battery voltage measured by the adapter itself (works on every car). */
  async readVoltage() {
    const text = (await this.cmd('ATRV')).join('');
    const v = parseFloat(text);
    return Number.isFinite(v) ? v : null;
  }

  /** Stored, pending and permanent trouble codes, plus the check engine light. */
  async readCodes() {
    const stored = parseDtcReply(await this.request('03', 8000), 0x43, this.isCan);
    const pending = parseDtcReply(await this.request('07', 8000), 0x47, this.isCan);
    let permanent = [];
    try { permanent = parseDtcReply(await this.request('0A', 8000), 0x4a, this.isCan); } catch { /* older cars */ }
    let status = null;
    if (this.supported.has(0x01)) {
      const m = (await this.request('0101')).find((x) => x[0] === 0x41 && x[1] === 0x01);
      if (m) status = parseReadiness(m.slice(2, 6));
    }
    return { stored, pending, permanent, milOn: status?.mil ?? null, time: Date.now() };
  }

  /** Clear codes (mode 04). Only called after you confirm in the app. */
  async clearCodes() {
    const lines = await this.cmd('04', 10000, true);
    const err = replyError(lines);
    if (err && err !== 'NO DATA') throw new Error(`Car replied "${err}" to clear codes`);
    const ok = parseMessages(lines).some((m) => m[0] === 0x44);
    if (!ok) throw new Error('The car did not confirm. Turn the engine OFF with the ignition ON, then try again.');
  }

  /** Freeze frame: the snapshot the car saved when a code turned on the light. */
  async readFreezeFrame() {
    const support = (await this.request('020000')).find((m) => m[0] === 0x42 && m[1] === 0x00);
    if (!support) return null;
    const pids = parseSupportedBitmask(0, support.slice(3, 7)).filter((p) => PID_BY_NUMBER.has(p));
    const dtcMsg = (await this.request('020200')).find((m) => m[0] === 0x42 && m[1] === 0x02);
    const dtc = dtcMsg && (dtcMsg[3] || dtcMsg[4]) ? decodeDtcBytes(dtcMsg[3], dtcMsg[4]) : null;
    const values = {};
    for (const p of pids) Object.assign(values, parsePidReply(await this.request('02' + pidHex(p) + '00'), 0x02));
    return { dtc, values };
  }

  /** Emissions readiness monitors (mode 01 PID 01). */
  async readReadiness() {
    const m = (await this.request('0101')).find((x) => x[0] === 0x41 && x[1] === 0x01);
    return m ? parseReadiness(m.slice(2, 6)) : null;
  }

  /** VIN, calibration IDs, ECU name and other facts about the car. */
  async readVehicleInfo() {
    const text = async (pid) => {
      try { return parseMode09Text(await this.request('09' + pidHex(pid), 8000), pid); } catch { return ''; }
    };
    const vin = await text(0x02);
    const calibration = await text(0x04);
    const ecuName = await text(0x0a);
    const extra = await this.readPids([0x1c, 0x51, 0x31, 0x30, 0x21, 0x4e, 0x4d]);
    return {
      vin, calibration, ecuName, protocol: this.protocolName, adapter: this.adapterVersion,
      voltage: await this.readVoltage(), pids: extra,
    };
  }

  /**
   * Misfire counts per cylinder from mode 06 (the car's own self-tests).
   * Only newer (CAN, about 2008+) cars report this, and not all of them.
   * MID A1 = all cylinders, A2 = cylinder 1 ... AD = cylinder 12.
   * TID 0B = average over the last 10 drives, TID 0C = this / last drive.
   */
  async readMisfires() {
    if (!this.isCan) return { supported: false, reason: 'Misfire counters need a newer car (CAN, about 2008 and later).' };
    const support = (await this.request('06A0')).find((m) => m[0] === 0x46 && m[1] === 0xa0);
    if (!support) return { supported: false, reason: 'This car does not report misfire counts over OBD2.' };
    const mids = parseSupportedBitmask(0xa0, support.slice(2, 6)).filter((m) => m >= 0xa2 && m <= 0xad);
    if (!mids.length) return { supported: false, reason: 'This car does not report per-cylinder misfire counts.' };
    const cylinders = [];
    for (const mid of mids) {
      const recs = parseMode06(await this.request('06' + pidHex(mid)));
      const cur = recs.find((r) => r.mid === mid && r.tid === 0x0c);
      const avg = recs.find((r) => r.mid === mid && r.tid === 0x0b);
      cylinders.push({ cylinder: mid - 0xa1, current: cur?.value ?? null, average: avg?.value ?? null });
    }
    return { supported: true, cylinders };
  }

  /**
   * Manufacturer-specific read for the Extras page (mode 21/22 only).
   * header = the module's CAN address, like "7E0". Only on 11-bit CAN cars.
   */
  async readCustom(header, request) {
    if (!['6', '8'].includes(this.protocol)) throw new Error('Manufacturer data needs an 11-bit CAN car (most 2008+ cars).');
    const req = request.replace(/\s+/g, '').toUpperCase();
    if (!/^2[12]/.test(req)) throw new Error('Only read requests (mode 21 or 22) are allowed.');
    try {
      await this.cmd('ATSH' + header.toUpperCase());
      return await this.request(req, 5000);
    } finally {
      await this.cmd('ATSH7DF');  // back to the normal "talk to everyone" address
    }
  }

  async disconnect() {
    await this.t.disconnect();
  }
}
