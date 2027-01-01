// ---------------------------------------------------------------------------
// units.js - turns metric values into what you want to read.
// "us" = mph, °F, psi, miles.   "metric" = km/h, °C, kPa, km.
// ---------------------------------------------------------------------------

/**
 * Convert one value for display.
 * @param {string} kind   the PID kind from pids.js (speed, temp, ...)
 * @param {number|string|null} value  metric value
 * @param {'us'|'metric'} system
 * @returns {{value: number|string|null, unit: string, decimals: number}}
 */
export function convert(kind, value, system = 'us') {
  const us = system === 'us';
  if (value === null || value === undefined) return { value: null, unit: unitFor(kind, system), decimals: 0 };
  if (typeof value === 'string') return { value, unit: '', decimals: 0 };
  switch (kind) {
    case 'speed': return us ? { value: value * 0.621371, unit: 'mph', decimals: 0 } : { value, unit: 'km/h', decimals: 0 };
    case 'temp': return us ? { value: value * 9 / 5 + 32, unit: '°F', decimals: 0 } : { value, unit: '°C', decimals: 0 };
    case 'pressure': return us ? { value: value * 0.145038, unit: 'psi', decimals: 1 } : { value, unit: 'kPa', decimals: 0 };
    case 'boost': return us ? { value: value * 0.145038, unit: 'psi', decimals: 1 } : { value, unit: 'kPa', decimals: 0 };
    case 'distance': return us ? { value: value * 0.621371, unit: 'mi', decimals: 0 } : { value, unit: 'km', decimals: 0 };
    case 'fuelrate': return us ? { value: value * 0.264172, unit: 'gal/h', decimals: 2 } : { value, unit: 'L/h', decimals: 1 };
    case 'percent': return { value, unit: '%', decimals: 0 };
    case 'rpm': return { value, unit: 'rpm', decimals: 0 };
    case 'volt': return { value, unit: 'V', decimals: 2 };
    case 'deg': return { value, unit: '°', decimals: 1 };
    case 'flow': return { value, unit: 'g/s', decimals: 1 };
    case 'ratio': return { value, unit: 'λ', decimals: 2 };
    case 'seconds': return { value, unit: 's', decimals: 0 };
    case 'minutes': return { value, unit: 'min', decimals: 0 };
    default: return { value, unit: '', decimals: 0 };
  }
}

/** The unit label alone (used before any value has arrived). */
export function unitFor(kind, system = 'us') {
  return convert(kind, 0, system).unit;
}

/** Format a value as text, e.g. "72 °F" or "--" when there is no value. */
export function formatValue(kind, value, system = 'us') {
  const c = convert(kind, value, system);
  if (c.value === null) return '--';
  if (typeof c.value === 'string') return c.value;
  return `${c.value.toFixed(c.decimals)}${c.unit ? ' ' + c.unit : ''}`;
}
