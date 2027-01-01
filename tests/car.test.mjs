// Runs the real ObdCar code against a pretend ELM327 adapter (no Bluetooth).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObdCar } from '../js/elm327.js';

const REPLIES = {
  ATZ: '\r\rELM327 v1.5\r\r>', ATE0: 'ATE0\rOK\r\r>', ATL0: 'OK\r\r>', ATS0: 'OK\r\r>', ATH0: 'OK\r\r>', ATAT1: 'OK\r\r>', ATSP0: 'OK\r\r>',
  '0100': 'SEARCHING...\r4100BE3EB811\r\r>',
  '0120': '4120A0000001\r\r>',
  '0140': '4140FED00400\r\r>',
  ATDPN: 'A6\r\r>', ATDP: 'AUTO, ISO 15765-4 (CAN 11/500)\r\r>', ATRV: '12.6V\r\r>',
  '010C0D110405': '00C\r0:410C1AF80D3211\r1:800450055A\r\r>',
  '0101': '410182076504\r\r>',
  '03': '43020301017100\r\r>', '07': '4300\r\r>', '0A': 'NO DATA\r\r>',
  '020000': '42000040100000\r\r>',
  '020200': '4202000303\r\r>',
  '020C00': '420C001CE8\r\r>',
  '0902': '014\r0:4902013147314A\r1:43353434345237\r2:32353233363700\r\r>',
  '0904': 'NO DATA\r\r>', '090A': 'NO DATA\r\r>',
  '06A0': '46A07FF80000\r\r>',
  '04': '44\r\r>', ATSH7DF: 'OK\r\r>',
};

class FakeTransport {
  constructor() { this.sent = []; }
  async send(cmd) { this.sent.push(cmd); return REPLIES[cmd] ?? (cmd.startsWith('06A') ? `46${cmd.slice(2)}0B2400020000FFFF${cmd.slice(2)}0C2400010000FFFF\r\r>` : 'NO DATA\r\r>'); }
  async disconnect() {}
}

test('full session against a pretend adapter', async () => {
  const t = new FakeTransport();
  const car = new ObdCar(t);
  const info = await car.connect();
  assert.equal(car.isCan, true);
  assert.match(info.protocol, /CAN/);
  assert.ok(car.supported.has(0x0c) && car.supported.has(0x0d) && car.supported.has(0x05));

  const v = await car.readPids([0x0c, 0x0d, 0x11, 0x04, 0x05]);
  assert.equal(v[0x0c], 1726);
  assert.equal(v[0x0d], 50);
  assert.equal(v[0x05], 50);
  assert.ok(t.sent.includes('010C0D110405'), 'fast PIDs were asked for together');

  const codes = await car.readCodes();
  assert.deepEqual(codes.stored, ['P0301', 'P0171']);
  assert.deepEqual(codes.pending, []);
  assert.equal(codes.milOn, true);

  const ff = await car.readFreezeFrame();
  assert.equal(ff.dtc, 'P0303');
  assert.equal(ff.values[0x0c], 1850);

  const vi = await car.readVehicleInfo();
  assert.equal(vi.vin, '1G1JC5444R7252367');
  assert.equal(vi.voltage, 12.6);

  const mf = await car.readMisfires();
  assert.equal(mf.supported, true);
  assert.equal(mf.cylinders[0].cylinder, 1);
  assert.equal(mf.cylinders[0].current, 1);
  assert.equal(mf.cylinders[0].average, 2);

  await car.clearCodes();
  assert.ok(t.sent.includes('04'));
  await assert.rejects(() => car.readCustom('7E0', '2E0101'), /read requests/);
});
