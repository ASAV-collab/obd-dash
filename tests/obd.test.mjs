// Run with:  node --test tests/
// Checks the parts that decode the car's answers, using made-up replies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLines, parseMessages, parsePidReply, parseDtcReply, parseMode09Text, parseMode06, parseReadiness, replyError, assertReadOnly } from '../js/elm327.js';
import { decodeDtcBytes, describeCode } from '../js/dtc.js';
import { parseSupportedBitmask } from '../js/pids.js';
import { formatValue } from '../js/units.js';

test('RPM and speed from one batched CAN reply', () => {
  const msgs = parseMessages(cleanLines('410C1AF80D32\r\r>', '010C0D'));
  const v = parsePidReply(msgs);
  assert.equal(v[0x0c], 1726);
  assert.equal(v[0x0d], 50);
});

test('long (multi-frame) reply is joined back together', () => {
  const raw = '00C\r0:410C1AF80D32\r1:11800550 04A0\r\r>';
  const v = parsePidReply(parseMessages(cleanLines(raw)));
  assert.equal(v[0x0c], 1726);
  assert.equal(v[0x0d], 50);
  assert.ok(Math.abs(v[0x11] - 50.2) < 0.1);
  assert.equal(v[0x05], 0x50 - 40);
  assert.ok(Math.abs(v[0x04] - 62.7) < 0.1);
});

test('echo and SEARCHING lines are dropped, errors are found', () => {
  assert.deepEqual(cleanLines('0100\rSEARCHING...\r4100BE3EA813\r\r>', '0100'), ['4100BE3EA813']);
  assert.equal(replyError(cleanLines('NO DATA\r\r>')), 'NO DATA');
  assert.equal(replyError(cleanLines('UNABLE TO CONNECT\r>')), 'UNABLE TO CONNECT');
  assert.equal(replyError(['410C1AF8']), null);
});

test('supported PID bitmask', () => {
  const s = parseSupportedBitmask(0, [0xbe, 0x3e, 0xa8, 0x13]);
  assert.ok(s.includes(0x01) && s.includes(0x0c) && s.includes(0x0d) && s.includes(0x20));
  assert.ok(!s.includes(0x02));
});

test('trouble codes: CAN with count byte, and older cars', () => {
  assert.equal(decodeDtcBytes(0x01, 0x33), 'P0133');
  assert.equal(decodeDtcBytes(0xc1, 0x00), 'U0100');
  assert.equal(decodeDtcBytes(0x42, 0x34), 'C0234');
  assert.equal(decodeDtcBytes(0x92, 0x1f), 'B121F');
  const can = parseMessages(cleanLines('43020303017100\r>'));
  assert.deepEqual(parseDtcReply(can, 0x43, true), ['P0303', 'P0171']);
  const old = parseMessages(cleanLines('430303017104200000\r>'));
  assert.deepEqual(parseDtcReply(old, 0x43, false), ['P0303', 'P0171', 'P0420']);
  assert.deepEqual(parseDtcReply(parseMessages(['4300']), 0x43, true), []);
});

test('VIN from a multi-frame mode 09 reply', () => {
  const raw = '014\r0:4902013147314A\r1:43353434345237\r2:32353233363700\r>';
  assert.equal(parseMode09Text(parseMessages(cleanLines(raw)), 0x02), '1G1JC5444R7252367');
});

test('mode 06 misfire records', () => {
  const recs = parseMode06(parseMessages(['46A20B2400180000FFFFA20C2400050000FFFF']));
  assert.equal(recs.length, 2);
  assert.equal(recs[0].tid, 0x0b); assert.equal(recs[0].value, 0x18);
  assert.equal(recs[1].tid, 0x0c); assert.equal(recs[1].value, 5);
});

test('readiness monitors', () => {
  const r = parseReadiness([0x82, 0x07, 0xe5, 0x04]); // MIL on, 2 codes, gasoline
  assert.equal(r.mil, true); assert.equal(r.dtcCount, 2); assert.equal(r.diesel, false);
  const evap = r.monitors.find((m) => m.name === 'Evaporative system');
  assert.equal(evap.available, true); assert.equal(evap.complete, false);
  const cat = r.monitors.find((m) => m.name === 'Catalyst');
  assert.equal(cat.complete, true);
});

test('read-only safety filter', () => {
  assert.doesNotThrow(() => assertReadOnly('010C'));
  assert.doesNotThrow(() => assertReadOnly('ATZ'));
  assert.doesNotThrow(() => assertReadOnly('22F190'));
  assert.throws(() => assertReadOnly('04'));          // clear only when confirmed
  assert.doesNotThrow(() => assertReadOnly('04', true));
  assert.throws(() => assertReadOnly('2E F1 90 00')); // write data
  assert.throws(() => assertReadOnly('3101FF00'));    // run routine
  assert.throws(() => assertReadOnly('1002'));        // programming session
  assert.throws(() => assertReadOnly('ATPP0CSV'));    // adapter memory write
});

test('code descriptions and units', () => {
  assert.equal(describeCode('P0301').severity, 3);
  assert.match(describeCode('P0301').title, /Cylinder 1 misfire/);
  assert.equal(describeCode('P1234').manufacturer, true);
  assert.equal(describeCode('P0999').known, false);
  assert.equal(formatValue('speed', 100, 'us'), '62 mph');
  assert.equal(formatValue('temp', 90, 'us'), '194 °F');
  assert.equal(formatValue('temp', 90, 'metric'), '90 °C');
});
