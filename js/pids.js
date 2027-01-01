// ---------------------------------------------------------------------------
// pids.js - the list of live values ("PIDs") a car can report, and how to
// turn the raw bytes from the car into real numbers.
//
// Every value is worked out in METRIC units here (km/h, °C, kPa, km).
// units.js turns them into mph / °F / psi / miles when you pick US units.
//
// How a PID works, in one example:
//   The app asks for RPM by sending "010C" (mode 01 = "show current data",
//   PID 0C = engine RPM). The car answers "41 0C 1A F8". The bytes after
//   "41 0C" are called A and B. For RPM the formula is (256*A + B) / 4,
//   so 0x1A=26, 0xF8=248 -> (256*26 + 248) / 4 = 1726 RPM.
//
// To add a new value: add a line to PIDS below with its number, a name,
// how many data bytes it has, what kind of value it is, and its formula.
// ---------------------------------------------------------------------------

// Small helpers so the formulas below read nicely.
const pct = (a) => (a * 100) / 255;          // 0-255 -> 0-100 %
const trim = (a) => ((a - 128) * 100) / 128; // fuel trim, -100..+99 %
const word = (a, b) => a * 256 + b;          // two bytes -> one number

// Text lookups for a few PIDs that report a code instead of a number.
const FUEL_TYPES = [
  'Not available', 'Gasoline', 'Methanol', 'Ethanol', 'Diesel', 'LPG', 'CNG', 'Propane',
  'Electric', 'Bifuel (gasoline)', 'Bifuel (methanol)', 'Bifuel (ethanol)', 'Bifuel (LPG)',
  'Bifuel (CNG)', 'Bifuel (propane)', 'Bifuel (electric)', 'Bifuel (electric + combustion)',
  'Hybrid gasoline', 'Hybrid ethanol', 'Hybrid diesel', 'Hybrid electric',
  'Hybrid electric + combustion', 'Hybrid regenerative', 'Bifuel (diesel)',
];

const OBD_STANDARDS = {
  1: 'OBD-II (California ARB)', 2: 'OBD (federal EPA)', 3: 'OBD and OBD-II', 4: 'OBD-I',
  5: 'Not OBD compliant', 6: 'EOBD (Europe)', 7: 'EOBD and OBD-II', 8: 'EOBD and OBD',
  9: 'EOBD, OBD and OBD-II', 10: 'JOBD (Japan)', 11: 'JOBD and OBD-II', 12: 'JOBD and EOBD',
  13: 'JOBD, EOBD and OBD-II', 17: 'EMD', 18: 'EMD+', 19: 'HD OBD-C', 20: 'HD OBD',
  21: 'WWH OBD', 23: 'HD EOBD-I', 24: 'HD EOBD-I N', 25: 'HD EOBD-II', 26: 'HD EOBD-II N',
  28: 'OBDBr-1', 29: 'OBDBr-2', 30: 'KOBD (Korea)', 31: 'IOBD I', 32: 'IOBD II', 33: 'HD EOBD-IV',
};

const FUEL_SYSTEM = {
  0: 'Off', 1: 'Open loop (warming up)', 2: 'Closed loop (normal)',
  4: 'Open loop (engine load or fuel cut)', 8: 'Open loop (system fault)',
  16: 'Closed loop (with a fault)',
};

// kind tells units.js how to show the number:
//   percent, temp, speed, rpm, pressure, distance, volt, deg, seconds,
//   minutes, ratio, flow (g/s), fuelrate (L/h), count, text
export const PIDS = [
  { pid: 0x03, name: 'Fuel system status', bytes: 2, kind: 'text', decode: (a) => FUEL_SYSTEM[a] ?? `Code ${a}` },
  { pid: 0x04, name: 'Engine load', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x05, name: 'Coolant temperature', bytes: 1, kind: 'temp', decode: (a) => a - 40 },
  { pid: 0x06, name: 'Short term fuel trim (bank 1)', bytes: 1, kind: 'percent', decode: (a) => trim(a), single: true },
  { pid: 0x07, name: 'Long term fuel trim (bank 1)', bytes: 1, kind: 'percent', decode: (a) => trim(a), single: true },
  { pid: 0x08, name: 'Short term fuel trim (bank 2)', bytes: 1, kind: 'percent', decode: (a) => trim(a), single: true },
  { pid: 0x09, name: 'Long term fuel trim (bank 2)', bytes: 1, kind: 'percent', decode: (a) => trim(a), single: true },
  { pid: 0x0A, name: 'Fuel pressure', bytes: 1, kind: 'pressure', decode: (a) => a * 3 },
  { pid: 0x0B, name: 'Intake manifold pressure', bytes: 1, kind: 'pressure', decode: (a) => a },
  { pid: 0x0C, name: 'Engine RPM', bytes: 2, kind: 'rpm', decode: (a, b) => word(a, b) / 4 },
  { pid: 0x0D, name: 'Vehicle speed', bytes: 1, kind: 'speed', decode: (a) => a },
  { pid: 0x0E, name: 'Ignition timing advance', bytes: 1, kind: 'deg', decode: (a) => a / 2 - 64 },
  { pid: 0x0F, name: 'Intake air temperature', bytes: 1, kind: 'temp', decode: (a) => a - 40 },
  { pid: 0x10, name: 'Mass air flow (MAF)', bytes: 2, kind: 'flow', decode: (a, b) => word(a, b) / 100 },
  { pid: 0x11, name: 'Throttle position', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x14, name: 'O2 sensor voltage (bank 1, sensor 1)', bytes: 2, kind: 'volt', decode: (a) => a / 200 },
  { pid: 0x15, name: 'O2 sensor voltage (bank 1, sensor 2)', bytes: 2, kind: 'volt', decode: (a) => a / 200 },
  { pid: 0x16, name: 'O2 sensor voltage (bank 1, sensor 3)', bytes: 2, kind: 'volt', decode: (a) => a / 200 },
  { pid: 0x18, name: 'O2 sensor voltage (bank 2, sensor 1)', bytes: 2, kind: 'volt', decode: (a) => a / 200 },
  { pid: 0x19, name: 'O2 sensor voltage (bank 2, sensor 2)', bytes: 2, kind: 'volt', decode: (a) => a / 200 },
  { pid: 0x1C, name: 'OBD standard', bytes: 1, kind: 'text', decode: (a) => OBD_STANDARDS[a] ?? `Code ${a}` },
  { pid: 0x1F, name: 'Run time since engine start', bytes: 2, kind: 'seconds', decode: (a, b) => word(a, b) },
  { pid: 0x21, name: 'Distance driven with check engine light on', bytes: 2, kind: 'distance', decode: (a, b) => word(a, b) },
  { pid: 0x22, name: 'Fuel rail pressure (vs. manifold)', bytes: 2, kind: 'pressure', decode: (a, b) => word(a, b) * 0.079 },
  { pid: 0x23, name: 'Fuel rail pressure', bytes: 2, kind: 'pressure', decode: (a, b) => word(a, b) * 10 },
  { pid: 0x2C, name: 'Commanded EGR', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x2D, name: 'EGR error', bytes: 1, kind: 'percent', decode: (a) => trim(a) },
  { pid: 0x2E, name: 'Commanded evap purge', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x2F, name: 'Fuel level', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x30, name: 'Warm-ups since codes cleared', bytes: 1, kind: 'count', decode: (a) => a },
  { pid: 0x31, name: 'Distance since codes cleared', bytes: 2, kind: 'distance', decode: (a, b) => word(a, b) },
  { pid: 0x33, name: 'Barometric pressure', bytes: 1, kind: 'pressure', decode: (a) => a },
  { pid: 0x3C, name: 'Catalyst temperature (bank 1, sensor 1)', bytes: 2, kind: 'temp', decode: (a, b) => word(a, b) / 10 - 40 },
  { pid: 0x3E, name: 'Catalyst temperature (bank 2, sensor 1)', bytes: 2, kind: 'temp', decode: (a, b) => word(a, b) / 10 - 40 },
  { pid: 0x42, name: 'Control module voltage', bytes: 2, kind: 'volt', decode: (a, b) => word(a, b) / 1000 },
  { pid: 0x43, name: 'Absolute load', bytes: 2, kind: 'percent', decode: (a, b) => (word(a, b) * 100) / 255 },
  { pid: 0x44, name: 'Commanded air-fuel ratio (lambda)', bytes: 2, kind: 'ratio', decode: (a, b) => (word(a, b) * 2) / 65536 },
  { pid: 0x45, name: 'Relative throttle position', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x46, name: 'Outside air temperature', bytes: 1, kind: 'temp', decode: (a) => a - 40 },
  { pid: 0x47, name: 'Absolute throttle position B', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x49, name: 'Accelerator pedal position D', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x4A, name: 'Accelerator pedal position E', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x4C, name: 'Commanded throttle', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x4D, name: 'Time run with check engine light on', bytes: 2, kind: 'minutes', decode: (a, b) => word(a, b) },
  { pid: 0x4E, name: 'Time since codes cleared', bytes: 2, kind: 'minutes', decode: (a, b) => word(a, b) },
  { pid: 0x51, name: 'Fuel type', bytes: 1, kind: 'text', decode: (a) => FUEL_TYPES[a] ?? `Code ${a}` },
  { pid: 0x52, name: 'Ethanol fuel %', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x5A, name: 'Relative accelerator pedal position', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x5B, name: 'Hybrid battery remaining life', bytes: 1, kind: 'percent', decode: (a) => pct(a) },
  { pid: 0x5C, name: 'Engine oil temperature', bytes: 1, kind: 'temp', decode: (a) => a - 40 },
  { pid: 0x5D, name: 'Fuel injection timing', bytes: 2, kind: 'deg', decode: (a, b) => word(a, b) / 128 - 210 },
  { pid: 0x5E, name: 'Engine fuel rate', bytes: 2, kind: 'fuelrate', decode: (a, b) => word(a, b) / 20 },
];

// Fast lookup: PID number -> its definition.
export const PID_BY_NUMBER = new Map(PIDS.map((p) => [p.pid, p]));

/** Turn raw data bytes for one PID into a value (number or text). */
export function decodePid(pid, dataBytes) {
  const def = PID_BY_NUMBER.get(pid);
  if (!def || dataBytes.length < 1) return null;
  const [a = 0, b = 0, c = 0, d = 0] = dataBytes;
  return def.decode(a, b, c, d);
}

/** Show a PID number as two hex digits, like 0x0C -> "0C". */
export function pidHex(pid) {
  return pid.toString(16).toUpperCase().padStart(2, '0');
}

/**
 * "Which PIDs does this car support?" The car answers PID 00 / 20 / 40 ...
 * with 4 bytes = 32 yes/no bits. The first bit is PID base+1, the last is
 * base+32. If the last bit is on, the car also answers the next group.
 */
export function parseSupportedBitmask(base, bytes) {
  const found = [];
  for (let i = 0; i < 32; i++) {
    const byte = bytes[Math.floor(i / 8)] ?? 0;
    if (byte & (0x80 >> (i % 8))) found.push(base + i + 1);
  }
  return found;
}
