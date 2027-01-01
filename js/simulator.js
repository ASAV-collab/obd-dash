// ---------------------------------------------------------------------------
// simulator.js - a pretend car for Demo mode, so you can try every screen
// with no adapter and no car. It has the same functions as ObdCar.
// The engine revs up, shifts gears, warms up, and has a few fake problems
// (a cylinder 3 misfire and a lean condition) so the code screens have
// something to show.
// ---------------------------------------------------------------------------

import { PIDS } from './pids.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class DemoCar {
  constructor() {
    this.start = Date.now();
    this.isCan = true;
    this.protocol = '6';
    this.protocolName = 'Demo: ISO 15765-4 (CAN 11/500)';
    this.adapterVersion = 'Demo adapter';
    this.supported = new Set(PIDS.map((p) => p.pid).concat([0x01]));
    this.codes = { stored: ['P0303', 'P0171'], pending: ['P0420'], permanent: ['P0303'] };
    this.cleared = false;
  }

  async connect(progress = () => {}) {
    progress('Starting demo car...');
    await sleep(400);
    return { protocol: this.protocolName, adapter: this.adapterVersion };
  }

  /** Seconds since the demo started. */
  t() { return (Date.now() - this.start) / 1000; }

  /** A repeating 24-second drive: idle, accelerate through gears, cruise, slow down. */
  drive() {
    const t = this.t() % 24;
    let speed; let throttle;
    if (t < 3) { speed = 0; throttle = 0; }
    else if (t < 12) { speed = (t - 3) * 13; throttle = 55 + 30 * Math.sin(t * 2); }
    else if (t < 18) { speed = 117 + Math.sin(t) * 3; throttle = 22; }
    else { speed = Math.max(0, 117 - (t - 18) * 20); throttle = 0; }
    // Pretend 5-speed gearbox: RPM climbs, drops at each shift.
    const gears = [0, 20, 40, 65, 90, 999];
    let gear = 1;
    while (speed > gears[gear]) gear++;
    const low = gears[gear - 1];
    const span = Math.min(gears[gear], 130) - low || 1;
    let rpm = speed < 1 ? 780 + Math.sin(this.t() * 3) * 25 : 1400 + ((speed - low) / span) * 4200;
    if (t >= 12 && t < 18) rpm = 2300;
    return { speed: Math.max(0, speed), throttle: Math.max(0, Math.min(100, throttle)), rpm };
  }

  value(pid) {
    const { speed, throttle, rpm } = this.drive();
    const warm = Math.min(1, this.t() / 90);          // warms up over 90 seconds
    const coolant = 45 + warm * 45;                    // °C
    const map = 30 + throttle * 0.9;                   // kPa
    switch (pid) {
      case 0x03: return 'Closed loop (normal)';
      case 0x04: return 20 + throttle * 0.7;
      case 0x05: return coolant;
      case 0x06: return 2 + Math.sin(this.t()) * 3;
      case 0x07: return 9.4;                           // lean: matches the fake P0171
      case 0x08: return 1 + Math.sin(this.t() * 1.3) * 2;
      case 0x09: return 3.1;
      case 0x0A: return 380;
      case 0x0B: return map;
      case 0x0C: return rpm;
      case 0x0D: return speed;
      case 0x0E: return 10 + (throttle < 5 ? 5 : 20);
      case 0x0F: return 24 + warm * 8;
      case 0x10: return 3 + (rpm / 7000) * 60 * (0.3 + throttle / 100);
      case 0x11: return 12 + throttle * 0.8;
      case 0x14: return 0.45 + Math.sin(this.t() * 6) * 0.4;
      case 0x15: return 0.62;
      case 0x16: return 0.6;
      case 0x18: return 0.45 + Math.cos(this.t() * 6) * 0.4;
      case 0x19: return 0.6;
      case 0x1C: return 'OBD-II (California ARB)';
      case 0x1F: return Math.floor(this.t());
      case 0x21: return this.cleared ? 0 : 42;
      case 0x22: return 310;
      case 0x23: return 38000;
      case 0x2C: return throttle > 30 ? 0 : 12;
      case 0x2D: return 0;
      case 0x2E: return 18;
      case 0x2F: return 9;                             // low fuel, so a tile shows red
      case 0x30: return this.cleared ? 0 : 27;
      case 0x31: return this.cleared ? 0 : 1387;
      case 0x33: return 99;
      case 0x3C: return 350 + warm * 300;
      case 0x3E: return 340 + warm * 300;
      case 0x42: return rpm > 500 ? 14.1 : 12.5;
      case 0x43: return 18 + throttle * 0.6;
      case 0x44: return 1.0;
      case 0x45: return throttle;
      case 0x46: return 4;
      case 0x47: return 14 + throttle * 0.7;
      case 0x49: return 15 + throttle * 0.7;
      case 0x4A: return 8 + throttle * 0.35;
      case 0x4C: return throttle;
      case 0x4D: return this.cleared ? 0 : 61;
      case 0x4E: return this.cleared ? 0 : 2520;
      case 0x51: return 'Gasoline';
      case 0x52: return 10;
      case 0x5A: return throttle;
      case 0x5B: return 0;
      case 0x5C: return 50 + warm * 45;
      case 0x5D: return -2;
      case 0x5E: return 0.8 + (rpm / 7000) * 18 * (0.3 + throttle / 100);
      default: return null;
    }
  }

  async readPids(pids) {
    await sleep(60);
    const out = {};
    for (const p of pids) {
      const v = this.value(p);
      if (v !== null) out[p] = v;
    }
    return out;
  }

  async readVoltage() {
    return this.drive().rpm > 500 ? 14.2 + Math.sin(this.t()) * 0.05 : 12.6;
  }

  async readCodes() {
    await sleep(700);
    return { ...structuredClone(this.codes), milOn: this.codes.stored.length > 0, time: Date.now() };
  }

  async clearCodes() {
    await sleep(900);
    this.codes = { stored: [], pending: [], permanent: this.codes.permanent }; // permanent codes stay until the car re-tests itself
    this.cleared = true;
  }

  async readFreezeFrame() {
    await sleep(500);
    if (this.cleared) return null;
    return { dtc: 'P0303', values: { 0x04: 38.4, 0x05: 88, 0x06: 1.6, 0x07: 9.4, 0x0B: 41, 0x0C: 1854, 0x0D: 56, 0x0F: 27, 0x11: 17.3 } };
  }

  async readReadiness() {
    await sleep(400);
    const c = !this.cleared;
    return {
      mil: this.codes.stored.length > 0, dtcCount: this.codes.stored.length, diesel: false,
      monitors: [
        { name: 'Misfire', available: true, complete: true },
        { name: 'Fuel system', available: true, complete: true },
        { name: 'Components', available: true, complete: true },
        { name: 'Catalyst', available: true, complete: c },
        { name: 'Heated catalyst', available: false, complete: false },
        { name: 'Evaporative system', available: true, complete: false },
        { name: 'Secondary air', available: false, complete: false },
        { name: 'Oxygen sensor', available: true, complete: c },
        { name: 'Oxygen sensor heater', available: true, complete: c },
        { name: 'EGR / VVT', available: true, complete: c },
      ],
    };
  }

  async readVehicleInfo() {
    await sleep(600);
    return {
      vin: '1DEMO00CAR0000001', calibration: 'DEMO-CAL-1234', ecuName: 'ECM-EngineControl',
      protocol: this.protocolName, adapter: this.adapterVersion, voltage: await this.readVoltage(),
      pids: await this.readPids([0x1c, 0x51, 0x31, 0x30, 0x21, 0x4e, 0x4d]),
    };
  }

  async readMisfires() {
    await sleep(500);
    const bump = Math.floor(this.t() / 4);
    return {
      supported: true,
      cylinders: [1, 2, 3, 4].map((cyl) => ({
        cylinder: cyl,
        current: cyl === 3 ? 18 + bump : cyl === 1 ? 1 : 0,
        average: cyl === 3 ? 24 : 0,
      })),
    };
  }

  async readCustom() {
    throw new Error('Demo car: manufacturer data is simulated by the demo profile only.');
  }

  async disconnect() {}
}
