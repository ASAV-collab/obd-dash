// ---------------------------------------------------------------------------
// dtc.js - trouble code ("DTC") helpers: turn raw bytes into a code like
// P0301, and explain any code in plain English.
//
// What the letters mean:
//   P = Powertrain (engine and transmission)   B = Body (airbags, doors, A/C)
//   C = Chassis (ABS brakes, steering)          U = Network (modules talking)
// ---------------------------------------------------------------------------

import { DTC_CODES, CAUSES } from './dtc-codes.js';

/** Two bytes from the car -> a code like "P0301". */
export function decodeDtcBytes(b1, b2) {
  const letter = 'PCBU'[b1 >> 6];
  const digit = (b1 >> 4) & 0x3;
  const rest = (b1 & 0x0f).toString(16) + b2.toString(16).padStart(2, '0');
  return `${letter}${digit}${rest}`.toUpperCase();
}

export const SYSTEMS = {
  P: { name: 'Engine & transmission', short: 'Powertrain' },
  B: { name: 'Body', short: 'Body' },
  C: { name: 'Chassis (brakes, steering)', short: 'Chassis' },
  U: { name: 'Network (modules talking)', short: 'Network' },
};

export const SEVERITY = {
  3: { label: 'Serious', tone: 'danger', advice: 'Serious. Avoid driving if you can and get it checked soon. If the check engine light is FLASHING, slow down and stop driving: that can damage the catalytic converter.' },
  2: { label: 'Fix soon', tone: 'warn', advice: 'Get it checked soon. Usually OK to drive short distances, but it can get worse, waste fuel, or fail an emissions test.' },
  1: { label: 'Minor', tone: 'ok', advice: 'Minor. Usually safe to drive. Fix it when you can, and before an emissions test.' },
};

// What the third character means for P codes (the "subsystem").
const P_SUBSYSTEMS = {
  0: 'fuel, air or emissions', 1: 'fuel and air metering', 2: 'fuel and air metering (injectors)',
  3: 'ignition system or misfires', 4: 'emissions control', 5: 'vehicle speed, idle control or inputs',
  6: 'engine computer or its outputs', 7: 'transmission', 8: 'transmission', 9: 'transmission',
  A: 'hybrid system', B: 'hybrid system', C: 'hybrid system',
};

/** True when a code's meaning depends on the car brand (not universal). */
export function isManufacturerCode(code) {
  const d = code[1];
  if (code[0] === 'P') return d === '1' || (d === '3' && '0123'.includes(code[2]));
  return d === '1' || d === '2';
}

/**
 * Everything the app shows about one code.
 * @returns {{code, title, system, severity, causes, known, manufacturer, category}}
 */
export function describeCode(code) {
  const letter = code[0];
  const system = SYSTEMS[letter] ?? { name: 'Unknown', short: 'Unknown' };
  const entry = DTC_CODES[code];
  const manufacturer = isManufacturerCode(code);
  let category = `${system.name} code.`;
  if (letter === 'P') {
    const sub = P_SUBSYSTEMS[code[2]];
    if (sub) category = `Engine or transmission code in the ${sub} group.`;
  }
  if (manufacturer) category += ' This is a manufacturer-specific code, so its exact meaning depends on your car brand. Search the code with your make and model.';

  if (entry) {
    const [title, severity, causeKey] = entry;
    return { code, title, system, severity, causeKey, causes: CAUSES[causeKey] ?? CAUSES.general, known: true, manufacturer, category };
  }
  return {
    code,
    title: manufacturer ? `${system.short} code (brand-specific)` : `${system.short} code`,
    system,
    severity: 2,
    causeKey: 'general',
    causes: CAUSES.general,
    known: false,
    manufacturer,
    category,
  };
}
