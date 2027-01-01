// ---------------------------------------------------------------------------
// health.js - the status tiles on the Dashboard: which readings to show,
// when each one is GREEN (good), YELLOW (keep an eye on it), RED (bad) or
// BLUE (engine still warming up), and the explanation you see when you tap.
//
// All limits below are in METRIC (°C, %, volts). The app converts for display.
// They are general rules of thumb for normal gasoline cars, not exact
// factory specs for your car. Change any number here to suit your car.
// ---------------------------------------------------------------------------

// A reading "history" lets us judge sensors that should keep moving
// (like the front oxygen sensor). The app fills this in as values arrive.
export const history = {};
export function remember(pid, value) {
  if (typeof value !== 'number') return;
  const now = Date.now();
  const list = (history[pid] ??= []);
  list.push([now, value]);
  while (list.length && now - list[0][0] > 12000) list.shift();   // keep the last 12 seconds
}
export function clearHistory() {
  for (const k of Object.keys(history)) delete history[k];
}
function swing(pid) {
  const list = history[pid] ?? [];
  if (list.length < 6) return null;                                // not enough readings yet
  const vals = list.map((x) => x[1]);
  return Math.max(...vals) - Math.min(...vals);
}

// Helpers that return a tone and a short word for the tile.
const good = (word = 'Good') => ({ tone: 'good', word });
const warn = (word = 'Check') => ({ tone: 'warn', word });
const bad = (word = 'Bad') => ({ tone: 'bad', word });
const cool = (word = 'Warming up') => ({ tone: 'cool', word });
const plain = (word = '') => ({ tone: '', word });

/**
 * Each tile:
 *   id, label, pid (or special), rate(value, ctx) -> {tone, word},
 *   info: { what, normal, off } shown when you tap the tile.
 * ctx has: running (engine on?), idle (engine on and car stopped?)
 */
export const TILES = [
  {
    id: 'mil', label: 'Check engine light', special: 'mil',
    rate: (on) => (on == null ? plain('Tap Codes') : on ? bad('ON') : good('OFF')),
    info: {
      what: 'The orange engine-shaped light on your dash. The car turns it on when it stores a trouble code.',
      normal: 'OFF.',
      off: 'ON means there is at least one stored code. Open the Codes page to see what it is. FLASHING means a bad misfire right now: slow down and stop driving when it\'s safe.',
    },
  },
  {
    id: 'battery', label: 'Battery', special: 'voltage', kind: 'volt',
    rate: (v, ctx) => {
      if (ctx.running) return v < 12.8 || v > 15.2 ? bad(v < 12.8 ? 'Not charging' : 'Too high') : v < 13.2 || v > 14.8 ? warn() : good('Charging');
      return v < 12.0 ? bad('Low') : v < 12.4 ? warn('A bit low') : good();
    },
    info: {
      what: 'Battery voltage, measured by the adapter at the OBD2 port.',
      normal: 'Engine running: about 13.5 to 14.7 V (the alternator is charging). Engine off: 12.4 to 12.8 V.',
      off: 'Low while running usually means the alternator or a belt problem. Low with the engine off means a weak or drained battery. Above about 15 V means the charging system is overcharging.',
    },
  },
  {
    id: 'coolant', label: 'Coolant temp', pid: 0x05,
    rate: (c) => (c < 70 ? cool() : c > 112 ? bad('Overheating') : c > 105 ? warn('Hot') : good()),
    info: {
      what: 'Engine coolant temperature: how hot the engine is.',
      normal: 'About 195 to 220 °F (90 to 105 °C) once warmed up. Blue just means it is still warming up.',
      off: 'Above about 230 °F (110 °C): the engine is overheating. Pull over, turn it off, and don\'t open the radiator cap while hot. Check coolant level, the radiator fan and the thermostat. If it never warms up, the thermostat may be stuck open.',
    },
  },
  {
    id: 'iat', label: 'Intake air', pid: 0x0f,
    rate: (c) => (c <= -39 ? bad('Sensor?') : c > 65 ? bad('Very hot') : c > 50 ? warn('Hot') : good()),
    info: {
      what: 'Temperature of the air going into the engine.',
      normal: 'Close to the outside temperature when driving. It can rise 20 to 40 °F above outside when idling or stuck in traffic.',
      off: 'Very hot intake air (over about 150 °F / 65 °C) costs power and can cause knocking. A reading of exactly -40 usually means the sensor is unplugged or broken.',
    },
  },
  {
    id: 'ambient', label: 'Outside air', pid: 0x46,
    rate: (c) => (c <= -39 ? bad('Sensor?') : c <= 0 ? warn('Freezing') : c > 45 ? warn('Very hot') : good()),
    info: {
      what: 'Outside air temperature from the car\'s sensor (usually behind the front bumper).',
      normal: 'Whatever the weather is. It can read high right after parking in the sun or sitting in traffic.',
      off: 'Yellow at freezing means watch for ice. A reading of exactly -40 usually means the sensor is unplugged or broken.',
    },
  },
  {
    id: 'fuel', label: 'Fuel level', pid: 0x2f,
    rate: (p) => (p < 10 ? bad('Low fuel') : p < 25 ? warn('Getting low') : good()),
    info: {
      what: 'How full the gas tank is, in percent.',
      normal: 'Green above a quarter tank.',
      off: 'Yellow under a quarter tank, red under 10%. Running very low can overheat the fuel pump, so fill up soon.',
    },
  },
  {
    id: 'oil', label: 'Oil temp', pid: 0x5c,
    rate: (c) => (c < 70 ? cool() : c > 135 ? bad('Too hot') : c > 120 ? warn('Hot') : good()),
    info: {
      what: 'Engine oil temperature.',
      normal: 'About 195 to 240 °F (90 to 115 °C) once warm. It warms up slower than coolant.',
      off: 'Over about 250 °F (120 °C) the oil is working hard (towing, hot weather, hard driving). Over 275 °F (135 °C) let the engine cool down and check the oil level.',
    },
  },
  {
    id: 'load', label: 'Engine load', pid: 0x04,
    rate: (p) => (p > 90 ? warn('Working hard') : good()),
    info: {
      what: 'How hard the engine is working compared with its maximum, in percent.',
      normal: 'About 15 to 35% at idle, higher when you accelerate. Near 100% at full throttle is normal.',
      off: 'High load at idle with nothing on (no A/C) can mean a dragging brake, a bad sensor, or the engine struggling.',
    },
  },
  {
    id: 'stft', label: 'Short fuel trim', pid: 0x06,
    rate: (p) => (Math.abs(p) > 20 ? bad(p > 0 ? 'Very lean' : 'Very rich') : Math.abs(p) > 10 ? warn(p > 0 ? 'Lean' : 'Rich') : good()),
    info: {
      what: 'How much fuel the computer is adding (+) or taking away (-) right now to keep the mixture right. It jumps around, that\'s normal.',
      normal: 'Between -10% and +10%.',
      off: 'Big positive numbers mean the engine is running lean (too much air): often a vacuum leak or dirty MAF sensor. Big negative numbers mean rich: often a leaking injector or high fuel pressure.',
    },
  },
  {
    id: 'ltft', label: 'Long fuel trim', pid: 0x07,
    rate: (p) => (Math.abs(p) > 15 ? bad(p > 0 ? 'Very lean' : 'Very rich') : Math.abs(p) > 7 ? warn(p > 0 ? 'Lean' : 'Rich') : good()),
    info: {
      what: 'The fuel correction the computer has learned over time. More telling than the short trim.',
      normal: 'Between -7% and +7%.',
      off: 'Above +10% usually means a vacuum leak, dirty MAF sensor or weak fuel pump (codes P0171/P0174 can follow). Below -10% means running rich.',
    },
  },
  {
    id: 'o2front', label: 'O2 sensor (front)', pid: 0x14,
    rate: (v, ctx) => {
      const s = swing(0x14);
      if (!ctx.running) return plain('Engine off');
      if (s === null) return plain('Reading…');
      return s > 0.4 ? good('Switching') : warn('Not switching');
    },
    info: {
      what: 'The oxygen sensor before the catalytic converter. It should flick quickly between about 0.1 V and 0.9 V while the engine is warm.',
      normal: 'Green "Switching" means it\'s moving up and down, which is what a healthy sensor does.',
      off: '"Not switching" is normal for the first minute or two of a cold start. If it stays stuck once warm, the sensor may be old or there may be an exhaust leak.',
    },
  },
  {
    id: 'o2rear', label: 'O2 sensor (rear)', pid: 0x15,
    rate: (v, ctx) => {
      const s = swing(0x15);
      if (!ctx.running) return plain('Engine off');
      if (s === null) return plain('Reading…');
      return s > 0.5 ? warn('Switching a lot') : good('Steady');
    },
    info: {
      what: 'The oxygen sensor after the catalytic converter. It watches how well the converter is cleaning the exhaust.',
      normal: 'Fairly steady, usually around 0.5 to 0.8 V once warm.',
      off: 'If it switches up and down like the front sensor, the catalytic converter may be wearing out (code P0420 can follow). This is a rough guide only.',
    },
  },
  {
    id: 'maf', label: 'Air flow (MAF)', pid: 0x10,
    rate: (g, ctx) => (ctx.idle && g < 1.5 ? warn('Low') : good()),
    info: {
      what: 'How much air the engine is breathing, in grams per second.',
      normal: 'Roughly 2 to 7 g/s at idle for most engines (bigger engines read higher). It rises a lot when you accelerate.',
      off: 'Very low at idle can mean a dirty MAF sensor or an air leak after the sensor. Cleaning the sensor with MAF cleaner spray often helps.',
    },
  },
  {
    id: 'timing', label: 'Timing advance', pid: 0x0e,
    rate: (d) => (d < -5 ? warn('Retarded') : good()),
    info: {
      what: 'When the spark plugs fire, in degrees before the piston reaches the top.',
      normal: 'About 5° to 20° at idle, more while cruising.',
      off: 'Negative numbers while driving mean the computer is pulling timing to stop engine knock. Try higher octane fuel; if it keeps happening, the knock sensor or carbon build-up could be the cause.',
    },
  },
  {
    id: 'cat', label: 'Catalyst temp', pid: 0x3c,
    rate: (c) => (c > 900 ? bad('Too hot') : c > 850 ? warn('Hot') : good()),
    info: {
      what: 'Temperature inside the catalytic converter.',
      normal: 'About 750 to 1500 °F (400 to 800 °C) when warm.',
      off: 'Very high temperatures usually come from misfires or running rich, which can melt the converter. Check for misfire codes.',
    },
  },
  {
    id: 'fuelrate', label: 'Fuel use', pid: 0x5e,
    rate: () => plain(''),
    info: { what: 'How much fuel the engine is burning right now.', normal: 'Low at idle, much higher when accelerating.', off: 'There\'s no good or bad number: it depends on your engine and how you drive.' },
  },
  {
    id: 'runtime', label: 'Engine run time', pid: 0x1f,
    rate: () => plain(''),
    info: { what: 'How long the engine has been running since you started it.', normal: 'Any value.', off: 'Nothing to worry about here.' },
  },
];
